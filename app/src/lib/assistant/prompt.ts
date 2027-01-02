import { db } from '../../db/db';
import type {
  AssistantAction,
  AssistantInstruction,
  Claim,
  Project,
  Quote,
  Section,
  SectionContract,
  SectionPlan,
  Source,
} from '../../db/types';
import { planPromptBlock, planTotals } from '../sectionPlan';
import { countWords } from '../words';
import type { LlmMessage } from './types';

export { countWords };

/** Бюджеты символов: контекст не должен раздувать запрос. */
const LIMITS = {
  /** Бюджет блока «правила + инструкции» (инструкции не обрезаются по середине). */
  system: 8000,
  contract: 2500,
  plan: 3500,
  sample: 1200,
  samples: 2,
  glossary: 1500,
  claims: 1200,
  text: 4000,
  /** Уже написанная часть раздела при «Продолжить»: почти без обрезки. */
  continuation: 30000,
  sources: 2500,
  quotes: 2500,
  promptLog: 12000,
};

function cut(text: string, limit: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= limit) return trimmed;
  return `${trimmed.slice(0, limit)}…`;
}

export interface PromptContext {
  project: Project;
  section: Section | null;
  contract: SectionContract | null;
  /** План подраздела (объёмы по пунктам), если загружен пользователем. */
  plan: SectionPlan | null;
  /** Допустимое отклонение объёма, % (из параметров работы). */
  tolerancePct?: number;
  latestText: string;
  samples: { title: string; text: string }[];
  claims: Claim[];
  sources: Source[];
  quotes: Quote[];
}

/** Загружает всё, что нужно для промпта: проект, раздел, паспорт, план, эталоны, глоссарий. */
export async function loadPromptContext(
  projectId: string,
  sectionId: string | null,
): Promise<PromptContext> {
  const [project, sections, variants, contracts, claims, sources, quotes, plan, work] =
    await Promise.all([
      db.projects.get(projectId),
      db.sections.where('projectId').equals(projectId).sortBy('order'),
      db.variants.where('projectId').equals(projectId).toArray(),
      db.contracts.where('projectId').equals(projectId).toArray(),
      db.claims.where('projectId').equals(projectId).toArray(),
      db.sources.where('projectId').equals(projectId).toArray(),
      db.quotes.where('projectId').equals(projectId).toArray(),
      sectionId
        ? db.sectionPlans.where('sectionId').equals(sectionId).first()
        : Promise.resolve(undefined),
      db.workSettings.where('projectId').equals(projectId).first(),
    ]);

  if (!project) throw new Error('Проект не найден.');

  const section = sectionId ? sections.find((item) => item.id === sectionId) ?? null : null;
  const contract = sectionId
    ? contracts.find((item) => item.sectionId === sectionId) ?? null
    : null;

  const latestOf = (id: string) => {
    const list = variants.filter((variant) => variant.sectionId === id);
    return list.reduce(
      (max, variant) => (!max || variant.version > max.version ? variant : max),
      undefined as (typeof list)[number] | undefined,
    );
  };

  const latestText = section ? latestOf(section.id)?.text ?? '' : '';

  // Эталоны стиля: утверждённые разделы, ближайшие по порядку к текущему.
  const sectionOrder = new Map(sections.map((item) => [item.id, item.order]));
  const approved = sections
    .filter((item) => item.id !== sectionId)
    .map((item) => ({ section: item, variant: latestOf(item.id) }))
    .filter(
      (entry) =>
        entry.variant?.status === 'approved' && entry.variant.text.trim().length > 0,
    )
    .sort((a, b) => {
      const da = Math.abs((sectionOrder.get(a.section.id) ?? 0) - (section?.order ?? 0));
      const db = Math.abs((sectionOrder.get(b.section.id) ?? 0) - (section?.order ?? 0));
      return da - db;
    })
    .slice(0, LIMITS.samples)
    .map((entry) => ({
      title: entry.section.title || 'Без названия',
      text: entry.variant!.text,
    }));

  return {
    project,
    section,
    contract,
    plan: plan ?? null,
    tolerancePct: work?.tolerancePct,
    latestText,
    samples: approved,
    claims: claims.filter((claim) => claim.sectionId === sectionId),
    sources,
    quotes,
  };
}

function contextBlocks(ctx: PromptContext): string[] {
  const blocks: string[] = [];

  if (ctx.plan && ctx.plan.items.length > 0) {
    blocks.push(cut(planPromptBlock(ctx.plan, ctx.tolerancePct), LIMITS.plan));
  }

  if (ctx.contract) {
    const parts: string[] = [];
    if (ctx.contract.goal.trim()) parts.push(`Цель: ${ctx.contract.goal.trim()}`);
    if (ctx.contract.thesis.trim()) parts.push(`Главный тезис: ${ctx.contract.thesis.trim()}`);
    if (ctx.contract.promises.length > 0) {
      parts.push(`Обещания раздела:\n${ctx.contract.promises.map((p) => `- ${p}`).join('\n')}`);
    }
    if (ctx.contract.terms.length > 0) {
      parts.push(`Термины: ${ctx.contract.terms.join(', ')}`);
    }
    if (parts.length > 0) {
      blocks.push(`КОНТРАКТ РАЗДЕЛА:\n${cut(parts.join('\n'), LIMITS.contract)}`);
    }
  }

  if (ctx.samples.length > 0) {
    const samples = ctx.samples
      .map((sample) => `[${sample.title}]\n${cut(sample.text, LIMITS.sample)}`)
      .join('\n\n');
    blocks.push(
      `ЭТАЛОННЫЕ ФРАГМЕНТЫ (стиль уже утверждённых разделов, опирайся на них):\n${samples}`,
    );
  }

  const glossary = ctx.project.glossary.trim();
  if (glossary) {
    blocks.push(`ГЛОССАРИЙ ПРОЕКТА:\n${cut(glossary, LIMITS.glossary)}`);
  }

  if (ctx.claims.length > 0) {
    const claims = ctx.claims.map((claim) => `- ${claim.text}`).join('\n');
    blocks.push(`УТВЕРЖДЕНИЯ РАЗДЕЛА:\n${cut(claims, LIMITS.claims)}`);
  }

  return blocks;
}

/** Базовые правила: всегда в промпте, в коде (не редактируются в UI). */
const BASE_RULES = [
  'Правила:',
  '- пиши на русском языке, научным стилем, безличные конструкции;',
  '- не выдумывай источники, цифры и факты: если данных нет, скажи об этом прямо;',
  '- ссылки на источники сохраняй в формате [n], если они есть в исходном тексте;',
  '- не добавляй вводных фраз вроде «Вот текст» — выдавай только результат.',
];

/** Блок редактируемых инструкций проекта (global → action → section). */
function instructionsBlock(instructions: AssistantInstruction[]): string {
  if (instructions.length === 0) return '';
  const parts = instructions
    .filter((item) => item.body.trim().length > 0)
    .map((item) => `[${item.title.trim() || 'Инструкция'}]\n${item.body.trim()}`);
  if (parts.length === 0) return '';
  return `ИНСТРУКЦИИ ПРОЕКТА (выполняй обязательно, приоритет выше общих правил):\n${parts.join('\n\n')}`;
}

function systemPrompt(ctx: PromptContext, instructions: AssistantInstruction[] = []): string {
  const profile = [
    'Ты — научный редактор диссертационного исследования.',
    `Тема диссертации: ${ctx.project.title}`,
    ctx.project.researchQuestion.trim()
      ? `Исследовательский вопрос: ${ctx.project.researchQuestion.trim()}`
      : '',
    ctx.project.styleGuide.trim() ? `Стилевой профиль: ${ctx.project.styleGuide.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const blocks = [profile, instructionsBlock(instructions), BASE_RULES.join('\n')].filter(Boolean);

  // Инструкции проекта важнее профиля: при нехватке места режем профиль, а не инструкции.
  const total = blocks.join('\n\n').length;
  if (total <= LIMITS.system) return blocks.join('\n\n');

  const overflow = total - LIMITS.system;
  const trimmedProfile = cut(profile, Math.max(400, profile.length - overflow));
  return [trimmedProfile, instructionsBlock(instructions), BASE_RULES.join('\n')]
    .filter(Boolean)
    .join('\n\n');
}

function sectionHeader(ctx: PromptContext): string {
  const title = ctx.section?.title?.trim() || 'Без названия';
  return `Раздел: «${title}».`;
}

export interface BuiltPrompt {
  messages: LlmMessage[];
  /** Текст промпта для истории (system + user). */
  logText: string;
}

/** Параметры сборки промпта: инструкции проекта и требования к объёму. */
export interface PromptOptions {
  instructions?: AssistantInstruction[];
  /** Минимум слов для generate_section (по умолчанию 1000). */
  minWords?: number;
  /** Максимум слов для generate_section (по умолчанию 1500). */
  maxWords?: number;
  /** Число абзацев для generate_section (по умолчанию 6). */
  paragraphs?: number;
  /** Текст, который модель уже написала: режим «Продолжить» (дописать, не повторяя). */
  previousOutput?: string;
}

/**
 * Собирает сообщения для выбранного действия.
 * `input` — то, что исполнитель написал в панели (уточнение, абзац, утверждение).
 */
export function buildPrompt(
  ctx: PromptContext,
  action: AssistantAction,
  input: string,
  options: PromptOptions = {},
): BuiltPrompt {
  const blocks = contextBlocks(ctx);
  const userInput = input.trim();
  const minWords = Math.max(50, options.minWords ?? 1000);
  const maxWords = Math.max(minWords, options.maxWords ?? 1500);
  const paragraphs = Math.max(2, options.paragraphs ?? 6);

  let user = '';
  let extra: string[] = [];

  switch (action) {
    case 'generate_section': {
      user = `Сгенерируй текст раздела. ${sectionHeader(ctx)}`;
      if (ctx.plan && ctx.plan.items.length > 0) {
        const totals = planTotals(ctx.plan);
        const limit = totals.limitWords
          ? ` Не более ${totals.limitWords} слов (${ctx.plan.maxPages} стр.).`
          : '';
        user += `\nОбъём: строго по плану подраздела — суммарно ${totals.minWords}–${totals.maxWords} слов.${limit}`;
        user +=
          '\nПиши пункт за пунктом по плану, каждый пункт начинай заголовком «### N. Название» и держи его объём в пределах ±10 %. Не сокращай и не резюмируй — давай полный текст раздела.';
        const withMethods = ctx.plan.items.filter((item) => (item.methods?.length ?? 0) > 0);
        if (withMethods.length > 0) {
          const list = withMethods
            .map((item) => `${item.code ? `${item.code}. ` : ''}${item.methods!.join(', ')}`)
            .join('; ');
          user +=
            `\nМетоды по пунктам плана (применяй каждый в своём пункте и назови в тексте явно): ${list}.`;
        }
      } else {
        user += `\nОбъём: от ${minWords} до ${maxWords} слов, ${paragraphs} абзацев по 150–250 слов. Не сокращай и не резюмируй — давай полный текст раздела.`;
      }
      user += '\nКаждый абзац — одна законченная мысль с проверяемым утверждением или фактом.';
      if (userInput) user += `\nУточнение исполнителя: ${userInput}`;
      const previous = (options.previousOutput ?? '').trim();
      if (previous) {
        user +=
          '\nПродолжи этот текст с того места, где он обрывается: напиши только новую часть, не повторяя уже написанное, тем же стилем и в той же структуре плана.';
        extra = [
          `УЖЕ НАПИСАННАЯ ЧАСТЬ РАЗДЕЛА (продолжай её, не пересказывай):\n${cut(
            previous,
            LIMITS.continuation,
          )}`,
        ];
      } else if (ctx.latestText.trim()) {
        extra = [
          `ТЕКУЩИЙ ТЕКСТ РАЗДЕЛА (учти, но не повторяй дословно):\n${cut(
            ctx.latestText,
            LIMITS.text,
          )}`,
        ];
      }
      break;
    }

    case 'rewrite_paragraph': {
      user = `Перепиши абзац в научном стиле, сохрани смысл и ссылки [n]. ${sectionHeader(
        ctx,
      )}`;
      if (userInput) user += `\nАбзац:\n${userInput}`;
      if (ctx.latestText.trim()) {
        extra = [
          `КОНТЕКСТ РАЗДЕЛА:\n${cut(ctx.latestText, LIMITS.text)}`,
        ];
      }
      break;
    }

    case 'pick_quotes': {
      user = `Подбери цитаты из источников и цитат проекта под утверждение. ${sectionHeader(
        ctx,
      )}`;
      if (userInput) user += `\nУтверждение: ${userInput}`;
      const sources = ctx.sources
        .map((source) => `- ${source.authors}, ${source.year ?? 'б.г.'}. ${source.title}`)
        .join('\n');
      if (sources) extra.push(`ИСТОЧНИКИ:\n${cut(sources, LIMITS.sources)}`);
      const quotes = ctx.quotes
        .map(
          (quote) =>
            `- ${cut(quote.text, 400)}${quote.page ? ` (с. ${quote.page})` : ''}`,
        )
        .join('\n');
      if (quotes) extra.push(`ЦИТАТЫ:\n${cut(quotes, LIMITS.quotes)}`);
      user +=
        '\nВерни список подходящих цитат с коротким пояснением, почему каждая подходит.';
      break;
    }

    case 'critique': {
      user = `Проведи критический разбор текста раздела. ${sectionHeader(ctx)}`;
      user +=
        '\nНайди: логические разрывы, противоречия с паспортом и утверждениями, повторы, неподтверждённые тезисы, отклонения от терминологии.';
      if (userInput) user += `\nОсобое внимание: ${userInput}`;
      if (ctx.latestText.trim()) {
        extra = [`ТЕКСТ РАЗДЕЛА:\n${cut(ctx.latestText, LIMITS.text)}`];
      }
      break;
    }

    case 'extract_claims': {
      user = `Извлеки ключевые утверждения из текста раздела. ${sectionHeader(ctx)}`;
      user +=
        '\nВерни строго JSON-массив без пояснений: [{"text": "формулировка", "kind": "thesis|argument|fact|counterargument"}].';
      if (userInput) user += `\nУточнение: ${userInput}`;
      if (ctx.latestText.trim()) {
        extra = [`ТЕКСТ РАЗДЕЛА:\n${cut(ctx.latestText, LIMITS.text)}`];
      }
      break;
    }
  }

  const userContent = [user, ...extra].join('\n\n');
  const system = systemPrompt(ctx, options.instructions ?? []);

  const messages: LlmMessage[] = [];
  const systemWithContext = [system, ...blocks].join('\n\n');
  messages.push({ role: 'system', content: systemWithContext });
  messages.push({ role: 'user', content: userContent });

  return {
    messages,
    logText: cut(`${systemWithContext}\n\n${userContent}`, LIMITS.promptLog),
  };
}

/** Подсчёт слов в тексте (для контроля объёма сгенерированного параграфа). */
// countWords импортируется из ../words и реэкспортируется выше.

/** Нужно ли предупредить о недоборе объёма. */
export function isTooShort(text: string, minWords: number): boolean {
  return countWords(text) < minWords;
}

export interface ExtractedClaim {
  text: string;
  kind: 'thesis' | 'argument' | 'fact' | 'counterargument';
}

/** Разбирает JSON-ответ модели с утверждениями (в т.ч. внутри ```json блока). */
export function parseClaimsJson(raw: string): ExtractedClaim[] {
  const cleaned = raw
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Ответ модели не содержит JSON-массива утверждений.');
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('Ответ модели не является массивом утверждений.');
  }
  const allowed = new Set(['thesis', 'argument', 'fact', 'counterargument']);
  return parsed
    .map((item) => {
      const record = (item ?? {}) as { text?: unknown; kind?: unknown };
      const text = typeof record.text === 'string' ? record.text.trim() : '';
      const kind = typeof record.kind === 'string' && allowed.has(record.kind)
        ? (record.kind as ExtractedClaim['kind'])
        : 'thesis';
      return { text, kind };
    })
    .filter((item) => item.text.length > 0);
}
