import type { SourceKind } from '../db/types';

/** Запись списка литературы, разобранная из текста файла. */
export interface ParsedBibEntry {
  /** Номер записи (из маркера [n] или по порядку). */
  bibNumber: number;
  /** Название раздела списка (например, «Монографии и учебные пособия»). */
  category: string;
  /** Полная запись без маркеров ссылок. */
  raw: string;
  authors: string;
  year: string;
  title: string;
  container: string;
  doi: string;
  url: string;
  kind: SourceKind;
}

const URL_LINE = /^https?:\/\/\S+$/i;
const MARKER = /\[(\d+)\]/g;
const DOI = /\b10\.\d{4,9}\/\S+/i;
const YEAR = /\b(1[89]\d{2}|20\d{2})\b/;
// «Иванов И.И.» / «Швец И.Ю., Швец Ю.Ю.» / «Петров А.Б. и др.» в начале записи.
const AUTHORS =
  /^([А-ЯЁA-Z][а-яёa-zA-Z-]+(?:\s+[А-ЯЁA-Z]\.(?:\s?[А-ЯЁA-Z]\.)?)(?:,\s*[А-ЯЁA-Z][а-яёa-zA-Z-]+\s+[А-ЯЁA-Z]\.(?:\s?[А-ЯЁA-Z]\.)?)*)(?:\s+и\s+др\.)?/;

const CATEGORY_PREFIXES = [
  'нормативные правовые акты',
  'монографии',
  'диссертационные исследования',
  'научные статьи',
  'статистические источники',
  'интернет-источники',
  'электронные ресурсы',
  'список использованных источников',
  'список литературы',
  'источники',
];

const CATEGORY_KIND: Array<[string, SourceKind]> = [
  ['нормативные', 'report'],
  ['монографии', 'book'],
  ['диссертационные', 'thesis'],
  ['научные статьи', 'article'],
  ['статистические', 'report'],
  ['интернет', 'web'],
  ['электронные', 'web'],
];

function kindByCategory(category: string, url: string): SourceKind {
  const lower = category.toLowerCase();
  for (const [prefix, kind] of CATEGORY_KIND) {
    if (lower.startsWith(prefix)) return kind;
  }
  if (url) return 'web';
  return 'article';
}

function isCategoryLine(line: string): boolean {
  if (line.length > 140 || MARKER.test(line)) {
    MARKER.lastIndex = 0;
    return false;
  }
  const lower = line.toLowerCase();
  return CATEGORY_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/** Инициалы перед фамилией: «И.И. Иванов», «А. Б. Петров». */
const AUTHORS_INITIALS_FIRST = /^([А-ЯЁA-Z]\.\s?(?:[А-ЯЁA-Z]\.\s?)?[А-ЯЁA-Z][а-яёa-zA-Z-]+)/;

/**
 * Авторы из произвольной строки (например, полной записи из notes),
 * если поле authors у источника пустое.
 */
export function extractAuthors(text: string): string {
  const raw = text.includes(' · ') ? (text.split(' · ').pop() ?? text) : text;
  const line = raw.trim();
  const direct = line.match(AUTHORS);
  if (direct) return direct[0].trim();
  const initialsFirst = line.match(AUTHORS_INITIALS_FIRST);
  if (initialsFirst) return initialsFirst[1].trim();
  return '';
}

function normalizeLine(line: string): string {
  return line.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Разбирает список литературы из текста (.docx/.txt/.md).
 * Строки-заголовки категорий задают раздел; записи — строки с маркерами [n]
 * или без них; строки-URL становятся отдельными веб-источниками.
 */
export function parseBibliography(text: string): ParsedBibEntry[] {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(normalizeLine)
    .filter(Boolean);

  const entries: ParsedBibEntry[] = [];
  let category = 'Без раздела';
  let counter = 0;

  for (const line of lines) {
    if (isCategoryLine(line)) {
      category = line;
      continue;
    }

    if (URL_LINE.test(line)) {
      counter += 1;
      entries.push({
        bibNumber: counter,
        category,
        raw: line,
        authors: '',
        year: '',
        title: line,
        container: '',
        doi: '',
        url: line,
        kind: 'web',
      });
      continue;
    }

    const markers = [...line.matchAll(MARKER)].map((m) => Number(m[1]));
    const raw = normalizeLine(line.replace(MARKER, ' '));
    if (!raw) continue;

    counter += 1;
    const bibNumber = markers.length > 0 ? markers[0] : counter;

    const urlMatch = line.match(/https?:\/\/\S+/i);
    const url = urlMatch ? urlMatch[0].replace(/[.,;]+$/, '') : '';
    const doiMatch = raw.match(DOI);
    const yearMatch = raw.match(YEAR);
    const authorsMatch = raw.match(AUTHORS);

    const authors = authorsMatch ? authorsMatch[0].trim() : '';
    let rest = authors ? raw.slice(authors.length).trim() : raw;
    const containerIdx = rest.indexOf('//');
    let container = '';
    if (containerIdx >= 0) {
      container = rest.slice(containerIdx + 2).trim();
      rest = rest.slice(0, containerIdx).trim();
    }
    const title = rest.replace(/[.,;]+$/, '').trim();

    entries.push({
      bibNumber,
      category,
      raw,
      authors,
      year: yearMatch ? yearMatch[1] : '',
      title: title || raw,
      container,
      doi: doiMatch ? doiMatch[0] : '',
      url,
      kind: kindByCategory(category, url),
    });
  }

  return entries;
}
