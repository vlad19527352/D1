import type { SectionPlan, SectionPlanItem } from '../db/types';
import { countWords } from './words';

/**
 * План подраздела (параграфа): разбор загруженного текста, расчёт целевых
 * объёмов (страницы → слова) и сверка сгенерированного текста с планом.
 */

/** Страница 14 pt, 1.5 интервала ≈ 250 слов. */
export const DEFAULT_WORDS_PER_PAGE = 250;
/** Допустимое отклонение объёма пункта от плана. */
export const PLAN_TOLERANCE = 0.1;

function uid(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `plan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  );
}

// ---------------------------------------------------------------------------
// Разбор текста плана
// ---------------------------------------------------------------------------

/** «(5–7 стр.)», «(0,5 стр.)», «(2,5 стр.)», «(1 с.)». */
const PAGES_IN_PARENS_RE =
  /\(\s*(\d+(?:[.,]\d+)?)\s*(?:[–—−-]\s*(\d+(?:[.,]\d+)?)\s*)?(?:стр\.?|страниц[аы]?|с\.)\s*\)/i;

/** Строка заканчивается объёмом в скобках (объём мог быть разорван переносом). */
const ENDS_WITH_PAGES_RE =
  /\(\s*\d+(?:[.,]\d+)?\s*(?:[–—−-]\s*\d+(?:[.,]\d+)?\s*)?(?:стр\.?|страниц[аы]?|с\.)\s*\)\s*$/i;

/** «Общий объём 2.1. – не более 25 стр.» */
const TOTAL_LIMIT_RE = /общ(?:ий|его)\s+объ[её]м/i;
const PAGES_NUMBER_RE = /(\d+(?:[.,]\d+)?)\s*(?:стр\.?|страниц)/gi;

/** Строка похожа на начало нового пункта («1. …», «Выводы …»). */
const NEW_ITEM_RE = /^(\d+(?:\.\d+)*\.?\s+\S|(выводы|заключение)(\s|$))/i;

function toNumber(raw: string): number {
  const value = Number(raw.replace(',', '.'));
  return Number.isFinite(value) ? value : 0;
}

export interface ParsedPlan {
  items: SectionPlanItem[];
  maxPages: number | null;
  warnings: string[];
}

export interface PlanParseOptions {
  /** Номер параграфа из названия раздела («2.1»): им дополняются номера пунктов. */
  sectionCode?: string;
}

/** Номер пункта приводится к нумерации параграфа: «1» → «2.1.1». */
function normalizeItemCode(code: string, sectionCode: string): string {
  if (!code || !sectionCode) return code;
  if (code === sectionCode || code.startsWith(`${sectionCode}.`)) return code;
  return `${sectionCode}.${code}`;
}

/** Номер из названия раздела: «Глава 2. …» → «2», «2.1. …» → «2.1». */
export function codeFromTitle(title: string): string {
  const text = title.trim();
  const chapter = text.match(/^глава\s+(\d+)(?:\s|\.|$)/i);
  if (chapter) return chapter[1];
  const numbered = text.match(/^(\d+(?:\.\d+)*)\.?\s+/);
  return numbered ? numbered[1] : '';
}

export interface SectionLike {
  id: string;
  parentId: string | null;
  title: string;
  order: number;
}

/**
 * Номер параграфа: из названия («2.1. …»), иначе из структуры —
 * номер главы (одна цифра) и порядковый номер параграфа внутри главы.
 */
export function sectionCodeOf(sections: SectionLike[], sectionId: string): string {
  const section = sections.find((item) => item.id === sectionId);
  if (!section) return '';
  const own = codeFromTitle(section.title);
  if (own.includes('.')) return own;

  const parent = section.parentId
    ? sections.find((item) => item.id === section.parentId)
    : undefined;
  if (!parent) return own;

  const chapter = codeFromTitle(parent.title);
  if (!chapter || chapter.includes('.')) return own;

  const siblings = sections
    .filter((item) => item.parentId === parent.id)
    .sort((a, b) => a.order - b.order);
  const index = siblings.findIndex((item) => item.id === section.id);
  if (index < 0) return own;
  return `${chapter}.${index + 1}`;
}

/** Перенумеровывает пункты верхнего уровня под новый номер параграфа (2.1.1, 2.1.2…). */
export function renumberItems(
  items: SectionPlanItem[],
  sectionCode: string,
): SectionPlanItem[] {
  const prefix = sectionCode.replace(/\.$/, '').trim();
  if (!prefix) return items;
  return items.map((item) => {
    if (item.level !== 0 || !item.code) return item;
    const tail = item.code.split('.').pop() ?? '';
    return tail ? { ...item, code: `${prefix}.${tail}` } : item;
  });
}

/** Разбирает текст плана (из .docx/.txt или вставленный вручную). */
export function parsePlanText(raw: string, options: PlanParseOptions = {}): ParsedPlan {
  const sectionCode = (options.sectionCode ?? '').replace(/\.$/, '');
  const text = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const warnings: string[] = [];
  const records: string[] = [];
  let maxPages: number | null = null;
  let buffer = '';

  const flush = () => {
    const value = buffer.trim();
    buffer = '';
    if (value) records.push(value);
  };

  for (const line of lines) {
    // «Общий объём … не более N стр.» — это лимит, а не пункт плана.
    if (TOTAL_LIMIT_RE.test(line)) {
      flush();
      const matches = [...line.matchAll(PAGES_NUMBER_RE)];
      const last = matches[matches.length - 1];
      if (last) maxPages = toNumber(last[1]);
      continue;
    }

    if (PAGES_IN_PARENS_RE.test(line)) {
      // Строка с объёмом завершает запись. Но если это начало нового пункта,
      // сначала закрываем накопленную запись (например, заголовок параграфа).
      if (buffer && NEW_ITEM_RE.test(line)) flush();
      const record = buffer ? `${buffer} ${line}` : line;
      buffer = '';
      records.push(record);
      continue;
    }

    if (buffer && NEW_ITEM_RE.test(line)) {
      // Новая запись без объёма — сохраняем предыдущую как есть.
      flush();
    }

    const candidate = buffer ? `${buffer} ${line}` : line;
    if (ENDS_WITH_PAGES_RE.test(candidate)) {
      // Объём был разорван переносом («(1,5–2» + «стр.)») — запись завершена.
      buffer = '';
      records.push(candidate);
      continue;
    }

    buffer = candidate;
  }
  flush();

  interface RawItem {
    code: string;
    title: string;
    pagesMin: number | null;
    pagesMax: number | null;
  }

  const rawItems: RawItem[] = [];

  for (const record of records) {
    const pagesMatch = record.match(PAGES_IN_PARENS_RE);
    let pagesMin: number | null = null;
    let pagesMax: number | null = null;
    if (pagesMatch) {
      pagesMin = toNumber(pagesMatch[1]);
      pagesMax = pagesMatch[2] ? toNumber(pagesMatch[2]) : pagesMin;
    }
    let body = pagesMatch ? record.replace(PAGES_IN_PARENS_RE, '').trim() : record;

    // Номер пункта в начале: «1.», «2.1.1.».
    let code = '';
    const numbered = body.match(/^(\d+(?:\.\d+)*)\.?\s+(.*)$/);
    if (numbered) {
      code = normalizeItemCode(numbered[1], sectionCode);
      body = numbered[2].trim();
    }
    const title = body.replace(/[.;:\s]+$/u, '').trim();
    if (!title) continue;

    rawItems.push({ code, title, pagesMin, pagesMax });
  }

  // Глубина нумерации: «1» → 1, «2.1.1» → 3. Заголовок самого параграфа
  // («2.1. Механизм реализации …») отбрасываем: это не пункт плана.
  const depthOf = (code: string): number => (code ? code.split('.').length : 0);
  // Заголовок параграфа («2.1. Название» без объёма) — не пункт плана.
  const planItems = rawItems.filter(
    (item) => !(item.pagesMin === null && depthOf(item.code) >= 2),
  );
  const numberedDepths = planItems.filter((item) => item.code).map((item) => depthOf(item.code));
  const minDepth = numberedDepths.length > 0 ? Math.min(...numberedDepths) : 0;

  const items: SectionPlanItem[] = [];
  let hasTop = false;

  for (const item of planItems) {
    const depth = depthOf(item.code);
    const isHeading = depth > 0 && depth < minDepth && item.pagesMin === null;
    if (isHeading) continue;

    let level: 0 | 1;
    if (depth > 0) {
      level = depth === minDepth ? 0 : 1;
    } else if (/^(выводы|заключение)(\s|$)/i.test(item.title)) {
      level = 0;
    } else {
      // Пункт без номера: подпункт, если уже начался пункт верхнего уровня.
      level = hasTop ? 1 : 0;
    }

    if (level === 0) hasTop = true;
    if (item.pagesMin === null) {
      warnings.push(`Не указан объём пункта: «${item.title}».`);
    }

    items.push({
      id: uid(),
      level,
      code: item.code,
      title: item.title,
      pagesMin: item.pagesMin,
      pagesMax: item.pagesMax,
    });
  }

  if (items.length === 0) {
    warnings.push('В тексте не найдено ни одного пункта плана с объёмом в страницах.');
  }

  return { items, maxPages, warnings };
}

// ---------------------------------------------------------------------------
// Целевые объёмы
// ---------------------------------------------------------------------------

export interface WordRange {
  minWords: number;
  maxWords: number;
}

export function pagesToWords(pages: number, wordsPerPage: number): number {
  return Math.max(1, Math.round((pages * wordsPerPage) / 5) * 5);
}

export function itemWordRange(
  item: SectionPlanItem,
  wordsPerPage: number,
): WordRange | null {
  const minPages = item.pagesMin ?? item.pagesMax;
  const maxPages = item.pagesMax ?? item.pagesMin;
  if (minPages == null || maxPages == null) return null;
  const min = pagesToWords(Math.min(minPages, maxPages), wordsPerPage);
  const max = pagesToWords(Math.max(minPages, maxPages), wordsPerPage);
  return { minWords: min, maxWords: Math.max(min, max) };
}

export interface PlanTopItem {
  item: SectionPlanItem;
  children: SectionPlanItem[];
  /** Диапазон слов пункта: из его страниц или сумма подпунктов. */
  range: WordRange | null;
}

/** Пункты верхнего уровня с подпунктами и целевыми объёмами. */
export function planTopItems(
  plan: Pick<SectionPlan, 'items' | 'wordsPerPage'>,
): PlanTopItem[] {
  const top: PlanTopItem[] = [];
  let current: PlanTopItem | null = null;

  for (const item of plan.items) {
    if (item.level === 0 || !current) {
      current = { item, children: [], range: null };
      top.push(current);
    } else {
      current.children.push(item);
    }
  }

  for (const entry of top) {
    let range = itemWordRange(entry.item, plan.wordsPerPage);
    if (!range && entry.children.length > 0) {
      const ranges = entry.children
        .map((child) => itemWordRange(child, plan.wordsPerPage))
        .filter((value): value is WordRange => value !== null);
      if (ranges.length > 0) {
        range = {
          minWords: ranges.reduce((sum, value) => sum + value.minWords, 0),
          maxWords: ranges.reduce((sum, value) => sum + value.maxWords, 0),
        };
      }
    }
    entry.range = range;
  }

  return top;
}

export interface PlanTotals {
  minWords: number;
  maxWords: number;
  /** Лимит «не более N стр.» в словах, если задан. */
  limitWords: number | null;
}

export function planTotals(
  plan: Pick<SectionPlan, 'items' | 'wordsPerPage' | 'maxPages'>,
): PlanTotals {
  let minWords = 0;
  let maxWords = 0;
  for (const entry of planTopItems(plan)) {
    if (!entry.range) continue;
    minWords += entry.range.minWords;
    maxWords += entry.range.maxWords;
  }
  const limitWords =
    plan.maxPages && plan.maxPages > 0
      ? pagesToWords(plan.maxPages, plan.wordsPerPage)
      : null;
  return { minWords, maxWords, limitWords };
}

export interface PlanSummary {
  topCount: number;
  itemCount: number;
  minPages: number;
  maxPages: number;
  limitPages: number | null;
  minWords: number;
  maxWords: number;
  /** Сколько пунктов плана имеют заданные методы. */
  itemsWithMethods: number;
}

/** Короткая сводка плана для интерфейса. */
export function planSummary(plan: SectionPlan): PlanSummary {
  const top = planTopItems(plan);
  const totals = planTotals(plan);
  let minPages = 0;
  let maxPages = 0;
  for (const entry of top) {
    if (!entry.range) continue;
    minPages += entry.range.minWords / plan.wordsPerPage;
    maxPages += entry.range.maxWords / plan.wordsPerPage;
  }
  return {
    topCount: top.length,
    itemCount: plan.items.length,
    minPages: Math.round(minPages * 10) / 10,
    maxPages: Math.round(maxPages * 10) / 10,
    limitPages: plan.maxPages,
    minWords: totals.minWords,
    maxWords: totals.maxWords,
    itemsWithMethods: plan.items.filter((item) => (item.methods?.length ?? 0) > 0).length,
  };
}

// ---------------------------------------------------------------------------
// Блок плана для промпта
// ---------------------------------------------------------------------------

function formatPages(pagesMin: number | null, pagesMax: number | null): string {
  if (pagesMin == null && pagesMax == null) return '';
  const min = pagesMin ?? pagesMax!;
  const max = pagesMax ?? pagesMin!;
  const fmt = (value: number) => String(value).replace('.', ',');
  const text = min === max ? `${fmt(min)} стр.` : `${fmt(min)}–${fmt(max)} стр.`;
  return ` (${text})`;
}

function formatWordRange(range: WordRange): string {
  return range.minWords === range.maxWords
    ? `${range.minWords} слов`
    : `${range.minWords}–${range.maxWords} слов`;
}

/**
 * Разбирает список методов параграфа: по строке на метод.
 * Принимает «• метод», «- метод», «1) метод», markdown-таблицу «| • | метод |»,
 * несколько методов в одной строке через запятую/точку с запятой.
 */
export function parseMethodsText(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    let value = line.trim();
    if (!value) continue;
    // markdown-таблица: «| • | метод |» → берём самую длинную ячейку
    if (value.startsWith('|')) {
      const cells = value
        .split('|')
        .map((cell) => stripMethodMarkers(cell))
        .filter((cell) => cell.length > 0 && !isSeparatorRow(cell));
      value = cells.sort((a, b) => b.length - a.length)[0] ?? '';
    }
    value = stripMethodMarkers(value);
    if (!value) continue;
    for (const part of value.split(/[;\n]| — /)) {
      const method = stripMethodMarkers(part).replace(/[.;, ]+$/u, '');
      if (!method) continue;
      const key = method.toLowerCase().replace(/ё/g, 'е');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(method);
    }
  }
  return out;
}

/** Маркеры списка в начале строки: «• », «- », «1) ». */
const METHOD_MARKERS = new Set(['•', '·', '▪', '◦', '-', '–', '—', '*', '‣']);

function stripMethodMarkers(raw: string): string {
  let value = raw.trim();
  for (;;) {
    const numbered = value.replace(/^\d+[.)][ \t]*/, '');
    if (numbered !== value) {
      value = numbered.trimStart();
      continue;
    }
    if (value.length > 0 && METHOD_MARKERS.has(value[0])) {
      value = value.slice(1).trimStart();
      continue;
    }
    return value;
  }
}

/** Строка-разделитель markdown-таблицы («---», «:---:»). */
function isSeparatorRow(value: string): boolean {
  for (const ch of value) {
    if (ch !== '-' && ch !== ':' && ch !== ' ') return false;
  }
  return true;
}

/** Строка списка методов для хранения в поле редактора. */
export function methodsToText(methods: string[] | undefined): string {
  return (methods ?? []).map((method) => `• ${method}`).join('\n');
}

/** Методы пункта в одну строку: «сравнительно-правовой анализ; экспертный опрос». */
export function methodsToInline(methods: string[] | undefined): string {
  return (methods ?? []).join('; ');
}

/** Разбирает методы из одной строки: разделители «;», «,», перенос строки. */
export function parseMethodsInline(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[;,\n]/)) {
    const method = stripMethodMarkers(part).replace(/[.;, ]+$/u, '');
    if (!method) continue;
    const key = method.toLowerCase().replace(/ё/g, 'е');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(method);
  }
  return out;
}

export const PLAN_FORMAT_RULES = [
  'ФОРМАТ ОТВЕТА ПО ПЛАНУ:',
  '- каждый пункт верхнего уровня начинай отдельной строкой-заголовком «### <номер>. Название пункта» — номер строго как в плане (например, «### 2.1.1. Правовой анализ…»);',
  '- для пункта без номера — «### Название пункта» (например, «### Выводы по параграфу 2.1.»);',
  '- подпункты раскрывай внутри своего пункта в указанном порядке, без заголовков «###»;',
  `- объём каждого пункта держи в пределах ±${Math.round(PLAN_TOLERANCE * 100)} % от указанного;`,
  '- если для пункта указаны методы — примени каждый из них именно в этом пункте и назови метод в тексте явно; не переноси методы одного пункта в другой;',
  '- не пропускай пункты плана и не добавляй новых.',
].join('\n');

/** Текст блока «ПЛАН ПОДРАЗДЕЛА» для system-части промпта. */
export function planPromptBlock(plan: SectionPlan, tolerancePct?: number): string {
  const top = planTopItems(plan);
  const totals = planTotals(plan);
  const lines: string[] = [
    `ПЛАН ПОДРАЗДЕЛА (обязательная структура; 1 страница ≈ ${plan.wordsPerPage} слов):`,
  ];

  const methods = plan.methods ?? [];
  if (methods.length > 0) {
    lines.push(`МЕТОДЫ ПАРАГРАФА (применяй именно их, называй в тексте явно):`);
    for (const method of methods) lines.push(`- ${method}`);
  }

  for (const entry of top) {
    const prefix = entry.item.code ? `${entry.item.code}. ` : '';
    const range = entry.range
      ? ` — ${formatWordRange(entry.range)}${formatPages(entry.item.pagesMin, entry.item.pagesMax)}`
      : '';
    const itemMethods = entry.item.methods ?? [];
    const methodsText = itemMethods.length > 0 ? `; методы: ${itemMethods.join(', ')}` : '';
    lines.push(`${prefix}${entry.item.title}${range}${methodsText}`);
    for (const child of entry.children) {
      const childRange = itemWordRange(child, plan.wordsPerPage);
      const childText = childRange
        ? ` — ${formatWordRange(childRange)}${formatPages(child.pagesMin, child.pagesMax)}`
        : '';
      lines.push(`   • ${child.title}${childText}`);
    }
  }

  if (totals.limitWords) {
    lines.push(`Общий объём: не более ${totals.limitWords} слов (${plan.maxPages} стр.).`);
  } else if (totals.maxWords > 0) {
    lines.push(`Общий объём: ${totals.minWords}–${totals.maxWords} слов.`);
  }

  const rules =
    tolerancePct != null && Number.isFinite(tolerancePct) && tolerancePct > 0
      ? PLAN_FORMAT_RULES.replace(
          `±${Math.round(PLAN_TOLERANCE * 100)} %`,
          `±${Math.round(tolerancePct)} %`,
        )
      : PLAN_FORMAT_RULES;
  lines.push(rules);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Сверка текста с планом
// ---------------------------------------------------------------------------

export type PlanRowStatus = 'ok' | 'under' | 'over' | 'missing';

export interface PlanCheckRow {
  item: SectionPlanItem;
  minWords: number;
  maxWords: number;
  actualWords: number;
  status: PlanRowStatus;
  /** Отклонение от границы диапазона в процентах (0 — в пределах допуска). */
  deviationPct: number;
}

export interface PlanCheckResult {
  rows: PlanCheckRow[];
  totalWords: number;
  totalMin: number;
  totalMax: number;
  totalStatus: 'ok' | 'under' | 'over';
  missing: number;
  deviated: number;
  extraBlocks: string[];
  /** В ответе нет разметки по пунктам плана — сверка по пунктам невозможна. */
  noMarkers: boolean;
  /** Лимит «не более N стр.» в словах, если задан планом. */
  limitWords: number | null;
}

interface Heading {
  start: number;
  end: number;
  /** Номер строки в тексте (с 0). */
  line: number;
  text: string;
}

const HEADING_MD_RE = /^#{1,4}\s+(.+?)\s*#*\s*$/;
const HEADING_BOLD_RE = /^\*\*(.+?)\*\*\s*$/;
const HEADING_NUM_RE = /^(\d+(?:\.\d+)*)\.?\s+\S/;

/** Заголовки пунктов в ответе модели (markdown ###, жирная строка, «N. Название»). */
function findHeadings(text: string): Heading[] {
  const headings: Heading[] = [];
  let offset = 0;
  let lineIndex = 0;

  for (const line of text.split('\n')) {
    const start = offset;
    offset += line.length + 1;
    const lineNumber = lineIndex;
    lineIndex += 1;
    const trimmed = line.trim();
    if (!trimmed) continue;

    let heading: string | null = null;
    const md = trimmed.match(HEADING_MD_RE);
    if (md) heading = md[1].trim();
    if (!heading) {
      const bold = trimmed.match(HEADING_BOLD_RE);
      if (bold) heading = bold[1].trim();
    }
    if (
      !heading &&
      trimmed.length <= 140 &&
      HEADING_NUM_RE.test(trimmed) &&
      !/[.,;:!?…]\s*$/.test(trimmed)
    ) {
      heading = trimmed;
    }
    if (heading) headings.push({ start, end: start + line.length, line: lineNumber, text: heading });
  }

  return headings;
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .trim();
}

function significantWords(value: string): string[] {
  return normalizeTitle(value)
    .split(' ')
    .filter((word) => word.length >= 5);
}

function headingCode(heading: string): string {
  const match = heading.match(/^\s*(\d+(?:\.\d+)*)\.?\s+/);
  return match ? match[1] : '';
}

/** Степень совпадения заголовка с пунктом плана (0 — не совпал). */
function matchScore(heading: string, item: SectionPlanItem): number {
  const hCode = headingCode(heading);
  if (item.code && hCode) return hCode === item.code ? 1 : 0;

  const h = normalizeTitle(heading);
  const t = normalizeTitle(item.title);
  if (!h || !t) return 0;
  if (h === t || h.includes(t) || t.includes(h)) return 0.9;

  const words = significantWords(item.title);
  if (words.length === 0) return 0;
  const matched = words.filter((word) => h.includes(word)).length;
  const ratio = matched / words.length;
  return ratio >= 0.5 ? ratio : 0;
}

/** Строки ответа, которые являются заголовками пунктов плана (для подсветки). */
export function matchedPlanLines(text: string, plan: SectionPlan): number[] {
  const top = planTopItems(plan);
  const headings = findHeadings(text);
  const used = new Set<number>();
  const lines: number[] = [];

  for (const entry of top) {
    let bestIndex = -1;
    let bestScore = 0;
    for (let i = 0; i < headings.length; i += 1) {
      if (used.has(i)) continue;
      const score = matchScore(headings[i].text, entry.item);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) {
      used.add(bestIndex);
      lines.push(headings[bestIndex].line);
    }
  }

  return lines;
}

/** Сверка сгенерированного текста с планом подраздела. */
export function checkPlanText(
  text: string,
  plan: SectionPlan,
  tolerancePct?: number,
): PlanCheckResult {
  const top = planTopItems(plan);
  const totals = planTotals(plan);
  const totalWords = countWords(text);
  const headings = findHeadings(text);
  const tolerance =
    tolerancePct != null && Number.isFinite(tolerancePct) && tolerancePct > 0
      ? Math.min(0.5, tolerancePct / 100)
      : PLAN_TOLERANCE;

  const result: PlanCheckResult = {
    rows: [],
    totalWords,
    totalMin: totals.minWords,
    totalMax: totals.maxWords,
    totalStatus: 'ok',
    missing: 0,
    deviated: 0,
    extraBlocks: [],
    noMarkers: headings.length === 0,
    limitWords: totals.limitWords,
  };

  if (totals.minWords > 0) {
    const low = totals.minWords * (1 - tolerance);
    const high = Math.min(
      totals.maxWords * (1 + tolerance),
      totals.limitWords ?? Number.POSITIVE_INFINITY,
    );
    if (totalWords < low) result.totalStatus = 'under';
    else if (totalWords > high) result.totalStatus = 'over';
  } else if (totals.limitWords && totalWords > totals.limitWords) {
    result.totalStatus = 'over';
  }

  const emptyRow = (entry: PlanTopItem, status: PlanRowStatus): PlanCheckRow => ({
    item: entry.item,
    minWords: entry.range?.minWords ?? 0,
    maxWords: entry.range?.maxWords ?? 0,
    actualWords: 0,
    status,
    deviationPct: 0,
  });

  if (headings.length === 0) {
    result.rows = top.map((entry) => emptyRow(entry, 'missing'));
    result.missing = top.length;
    return result;
  }

  // Сопоставляем пункты плана с заголовками ответа.
  const used = new Set<number>();
  const matches: { rowIndex: number; headingIndex: number }[] = [];

  for (const entry of top) {
    let bestIndex = -1;
    let bestScore = 0;
    for (let i = 0; i < headings.length; i += 1) {
      if (used.has(i)) continue;
      const score = matchScore(headings[i].text, entry.item);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    const rowIndex = result.rows.length;
    if (bestIndex === -1) {
      result.rows.push(emptyRow(entry, 'missing'));
      result.missing += 1;
      continue;
    }
    used.add(bestIndex);
    matches.push({ rowIndex, headingIndex: bestIndex });
    result.rows.push(emptyRow(entry, 'ok'));
  }

  // Блок пункта: от его заголовка до следующего сопоставленного заголовка.
  const byHeading = [...matches].sort((a, b) => a.headingIndex - b.headingIndex);
  const blocks: { from: number; to: number }[] = [];

  byHeading.forEach((match, position) => {
    const nextHeadingIndex =
      position + 1 < byHeading.length ? byHeading[position + 1].headingIndex : -1;
    const from = headings[match.headingIndex].end;
    const to = nextHeadingIndex >= 0 ? headings[nextHeadingIndex].start : text.length;
    blocks.push({ from, to });

    const row = result.rows[match.rowIndex];
    const actualWords = countWords(text.slice(from, to));
    row.actualWords = actualWords;

    if (row.minWords > 0) {
      const low = row.minWords * (1 - tolerance);
      const high = row.maxWords * (1 + tolerance);
      if (actualWords < low) {
        row.status = 'under';
        row.deviationPct = -Math.round(((row.minWords - actualWords) / row.minWords) * 100);
        result.deviated += 1;
      } else if (actualWords > high) {
        row.status = 'over';
        row.deviationPct = Math.round(((actualWords - row.maxWords) / row.maxWords) * 100);
        result.deviated += 1;
      }
    }
  });

  // Лишние заголовки: не сопоставлены и лежат вне блоков пунктов плана.
  result.extraBlocks = headings
    .filter((heading, index) => {
      if (used.has(index)) return false;
      return !blocks.some((block) => heading.start >= block.from && heading.start < block.to);
    })
    .map((heading) => heading.text);

  return result;
}
