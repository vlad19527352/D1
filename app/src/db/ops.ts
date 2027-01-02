import { db, newId } from './db';
import {
  makeAssistantRun,
  makeAssistantSettings,
  makeInstruction,
  makeCheckIssue,
  makeCheckRun,
  makeClaim,
  makeContract,
  makeLogicRun,
  makeQuote,
  makeSection,
  makeSource,
  makeVariant,
  nextOrderOf,
  nextVersionOf,
  type AssistantRunInit,
  type ClaimInit,
  type SourceDraft,
} from './factories';
import { evaluateLogic, isLockedBySupervisor } from '../lib/logic';
import { parseHeadings } from '../lib/splitHeadings';
import { DEFAULT_INSTRUCTIONS } from '../lib/assistant/instructions';
import type {
  AssistantInstruction,
  AssistantRun,
  AssistantSettings,
  BibEntryRef,
  CheckIssue,
  CheckIssueKind,
  Claim,
  ClaimKind,
  LogicRun,
  LogicRunTrigger,
  Project,
  Section,
  SectionContract,
  SectionPlan,
  SectionPlanItem,
  Source,
  SupervisorStatus,
  TextVariant,
  WorkSettings,
  WorkStructureChapter,
} from './types';
import {
  effectiveWordsPerPage,
  makeWorkSettings,
  workChapterTitle,
  workParagraphTitle,
} from '../lib/workSettings';

export interface NewSectionInit {
  title?: string;
  text?: string;
  importedFrom?: string;
}

/** Создаёт раздел вместе с первым вариантом текста. */
export async function createSection(
  projectId: string,
  init: NewSectionInit = {},
): Promise<{ section: Section; variant: TextVariant }> {
  const sections = await db.sections.where('projectId').equals(projectId).toArray();
  const section = makeSection(projectId, nextOrderOf(sections), init.title ?? '');
  section.contentUpdatedAt = Date.now();
  const variant = makeVariant({
    projectId,
    sectionId: section.id,
    text: init.text ?? '',
    importedFrom: init.importedFrom,
  });

  await db.transaction('rw', db.sections, db.variants, async () => {
    await db.sections.add(section);
    await db.variants.add(variant);
  });

  return { section, variant };
}

/** Добавляет новую версию текста на основе текущей. */
export async function createNextVariant(source: TextVariant): Promise<TextVariant> {
  await assertSectionEditable(source.sectionId);
  const variants = await db.variants.where('sectionId').equals(source.sectionId).toArray();
  const variant = makeVariant({
    projectId: source.projectId,
    sectionId: source.sectionId,
    version: nextVersionOf(variants),
    text: source.text,
    parentVariantId: source.id,
  });
  await db.variants.add(variant);
  await touchSectionContent(source.sectionId);
  return variant;
}

/** Добавляет вариант с готовым текстом (импорт файла). */
export async function createVariantFromText(params: {
  projectId: string;
  sectionId: string;
  text: string;
  parentVariantId?: string | null;
  importedFrom?: string;
}): Promise<TextVariant> {
  await assertSectionEditable(params.sectionId);
  const variants = await db.variants.where('sectionId').equals(params.sectionId).toArray();
  const variant = makeVariant({ ...params, version: nextVersionOf(variants) });
  await db.variants.add(variant);
  await touchSectionContent(params.sectionId);
  return variant;
}

/**
 * Удаляет версию текста. Единственную версию раздела удалить нельзя:
 * раздел без текста остался бы без версии. Удаление последней версии
 * возвращает true, чтобы интерфейс выбрал оставшуюся.
 */
export async function deleteVariant(variantId: string): Promise<void> {
  const variant = await db.variants.get(variantId);
  if (!variant) return;
  await assertSectionEditable(variant.sectionId);
  const variants = await db.variants.where('sectionId').equals(variant.sectionId).toArray();
  if (variants.length <= 1) {
    throw new Error(
      'Нельзя удалить единственную версию раздела. Сначала создайте новую версию.',
    );
  }
  await db.variants.delete(variantId);
  await touchSectionContent(variant.sectionId);
}

export async function saveVariantText(variantId: string, text: string): Promise<void> {
  const variant = await db.variants.get(variantId);
  if (variant) await assertSectionEditable(variant.sectionId);
  await db.variants.update(variantId, { text, updatedAt: Date.now() });
  if (variant) await touchSectionContent(variant.sectionId);
}

/**
 * Проверяет, что текст раздела можно менять: раздел, подтверждённый научным
 * руководителем, заблокирован до повторного согласования (статус «у руководителя»).
 */
async function assertSectionEditable(sectionId: string): Promise<void> {
  const section = await db.sections.get(sectionId);
  if (section && isLockedBySupervisor(section)) {
    throw new Error(
      'Текст раздела подтверждён научным руководителем — правка заблокирована. ' +
        'Чтобы изменить текст, переведите раздел в статус «у руководителя» (вкладка «Карта»).',
    );
  }
}

/** Отмечает, что текст раздела изменился: шлюз потребует повторной проверки. */
export async function touchSectionContent(sectionId: string): Promise<void> {
  await db.sections.update(sectionId, { contentUpdatedAt: Date.now() });
}

export async function updateVariantStatus(
  variantId: string,
  status: TextVariant['status'],
): Promise<void> {
  const variant = await db.variants.get(variantId);
  if (variant) await assertSectionEditable(variant.sectionId);
  await db.variants.update(variantId, { status });
}

export async function saveSectionTitle(sectionId: string, title: string): Promise<void> {
  await db.sections.update(sectionId, { title });
}

/** Ставит статус согласования раздела научным руководителем (и примечание, если есть). */
export async function setSupervisorStatus(
  sectionId: string,
  status: SupervisorStatus,
  note?: string,
): Promise<void> {
  const patch: Partial<Section> = { supervisorStatus: status, supervisorAt: Date.now() };
  if (note !== undefined) patch.supervisorNote = note;
  await db.sections.update(sectionId, patch);
}

export interface SplitResult {
  created: Section[];
  total: number;
}

/**
 * Разбивает раздел на подразделы по заголовкам текста («Глава 1. …», «Введение»,
 * «1.1. …», «1.3.1 …», «ЗАКЛЮЧЕНИЕ»): создаёт разделы с parentId по уровням
 * и раскладывает текст по ним. Исходный раздел становится блоком «Глава N…»
 * (если он есть в тексте), иначе первым блоком.
 */
export async function splitSectionByHeadings(sectionId: string): Promise<SplitResult> {
  const section = await db.sections.get(sectionId);
  if (!section) throw new Error('Раздел не найден.');
  if (isLockedBySupervisor(section)) {
    throw new Error('Раздел подтверждён научным руководителем — разбиение заблокировано.');
  }

  const children = await db.sections.where('parentId').equals(sectionId).toArray();
  if (children.length > 0) {
    throw new Error('У раздела уже есть подразделы — разбиение не требуется.');
  }

  const variants = await db.variants.where('sectionId').equals(sectionId).sortBy('version');
  const latest = variants[variants.length - 1];
  const text = latest?.text ?? '';
  if (!text.trim()) throw new Error('В разделе нет текста для разбиения.');

  const { preamble, blocks } = parseHeadings(text);
  if (blocks.length < 2 || !blocks.some((block) => block.kind === 'section' && block.depth >= 1)) {
    throw new Error('В тексте не найдено заголовков подразделов (1.1., 1.3.1 и т. п.).');
  }

  const importedFrom = latest?.importedFrom;
  const now = Date.now();
  const created: Section[] = [];

  // Исходный раздел переиспользуем под блок «Глава N…», если он есть в тексте.
  const chapterIndex = blocks.findIndex((block) => block.kind === 'chapter');
  const reuseIndex = chapterIndex >= 0 ? chapterIndex : 0;

  const orderByParent = new Map<string | null, number>();
  const nextOrder = (parentId: string | null): number => {
    const value = orderByParent.get(parentId) ?? 0;
    orderByParent.set(parentId, value + 1);
    return value;
  };

  // Идентификаторы уже распределённых блоков (исходный раздел известен заранее).
  let chapterSectionId: string | null = chapterIndex >= 0 ? section.id : null;
  let lastSectionId: string | null = null;

  const toAddSections: Section[] = [];
  const toAddVariants: TextVariant[] = [];
  let rootPatch: Partial<Section> | null = null;
  let rootText = '';

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    const blockText = index === 0 && preamble ? `${preamble}\n\n${block.text}`.trim() : block.text;

    // Родитель: глава и «Введение»/«Заключение» — верхний уровень,
    // подраздел — глава, подпункт — последний подраздел выше по тексту.
    let parentId: string | null = null;
    if (block.kind === 'chapter' || block.kind === 'standalone') {
      parentId = null;
    } else if (block.depth <= 1) {
      parentId = chapterSectionId;
    } else {
      parentId = lastSectionId ?? chapterSectionId;
    }

    if (index === reuseIndex) {
      rootPatch = {
        title: block.title,
        parentId,
        order: nextOrder(parentId),
        contentUpdatedAt: now,
      };
      rootText = blockText;
      if (block.kind === 'chapter') chapterSectionId = section.id;
      if (block.kind === 'section' && block.depth <= 1) lastSectionId = section.id;
      continue;
    }

    const node = makeSection(section.projectId, nextOrder(parentId), block.title);
    node.parentId = parentId;
    node.createdAt = now;
    node.contentUpdatedAt = now;
    if (block.kind === 'chapter') chapterSectionId = node.id;
    if (block.kind === 'section' && block.depth <= 1) lastSectionId = node.id;
    toAddSections.push(node);
    toAddVariants.push(
      makeVariant({
        projectId: section.projectId,
        sectionId: node.id,
        text: blockText,
        importedFrom,
      }),
    );
    created.push(node);
  }

  await db.transaction('rw', db.sections, db.variants, async () => {
    if (rootPatch) {
      await db.sections.update(section.id, rootPatch);
      if (latest) await db.variants.update(latest.id, { text: rootText, updatedAt: now });
    }
    if (toAddSections.length > 0) await db.sections.bulkAdd(toAddSections);
    if (toAddVariants.length > 0) await db.variants.bulkAdd(toAddVariants);
  });

  return { created, total: blocks.length };
}

export async function deleteSectionCascade(sectionId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.sections, db.variants, db.quotes, db.claims, db.contracts, db.sectionPlans],
    async () => {
      await db.variants.where('sectionId').equals(sectionId).delete();
      await db.contracts.where('sectionId').equals(sectionId).delete();
      await db.sectionPlans.where('sectionId').equals(sectionId).delete();
      // Утверждения удалённого раздела остаются в реестре, но теряют привязку.
      const allClaims = await db.claims.toArray();
      await db.claims.bulkPut(
        allClaims
          .filter((claim) => claim.sectionId === sectionId)
          .map((claim) => ({ ...claim, sectionId: null })),
      );
      await db.sections.delete(sectionId);
    },
  );
}

export async function createSource(projectId: string, draft: SourceDraft): Promise<Source> {
  const source = makeSource(projectId, draft);
  await db.sources.add(source);
  return source;
}

/** Пакетный импорт списка литературы (записи из .docx/.txt). */
export async function importSources(
  projectId: string,
  items: Array<SourceDraft & { notes?: string }>,
): Promise<number> {
  const sources = items.map((item) => {
    const source = makeSource(projectId, item);
    if (item.notes) source.notes = item.notes;
    return source;
  });
  if (sources.length === 0) return 0;
  await db.sources.bulkAdd(sources);
  return sources.length;
}

export async function deleteSourceCascade(sourceId: string): Promise<void> {
  await db.transaction('rw', db.sources, db.quotes, async () => {
    await db.quotes.where('sourceId').equals(sourceId).delete();
    await db.sources.delete(sourceId);
  });
}

export async function createQuote(params: {
  projectId: string;
  sourceId: string;
  text: string;
  page?: string;
  tag?: string;
  variantId?: string | null;
}): Promise<void> {
  await db.quotes.add(makeQuote(params));
}

export async function deleteQuote(quoteId: string): Promise<void> {
  await db.quotes.delete(quoteId);
}

// ---------------------------------------------------------------------------
// Сверка ссылок и списка литературы
// ---------------------------------------------------------------------------

/** Сырые данные замечания из link_issues.json. */
interface RawIssue {
  section?: string;
  paragraph?: number | null;
  shown?: string;
  number?: number | null;
  url?: string;
  context?: string;
  reason?: string;
  found?: BibEntryRef[];
  index?: number;
  text?: string;
  category?: string;
  markers?: string[];
  urls?: string[];
}

export interface LinkIssuesPayload {
  summary?: Record<string, unknown>;
  broken_links?: RawIssue[];
  ambiguous_links?: RawIssue[];
  unused_sources?: RawIssue[];
  used_sources?: RawIssue[];
}

function toEntryRef(raw: RawIssue): BibEntryRef {
  return {
    index: Number(raw.index ?? 0),
    text: String(raw.text ?? ''),
    category: String(raw.category ?? ''),
    markers: Array.isArray(raw.markers) ? raw.markers : [],
    urls: Array.isArray(raw.urls) ? raw.urls : [],
  };
}

/**
 * Превращает запись о проблемной ссылке (broken/ambiguous) в CheckIssue.
 * Оба вида отличаются только kind, поэтому разбор полей общий.
 */
function makeLinkIssue(
  projectId: string,
  runId: string,
  kind: CheckIssueKind,
  raw: RawIssue,
): CheckIssue {
  return makeCheckIssue({
    projectId,
    runId,
    kind,
    section: raw.section ?? '',
    paragraph: raw.paragraph ?? null,
    shown: raw.shown ?? '',
    number: raw.number ?? null,
    url: raw.url ?? '',
    context: raw.context ?? '',
    reason: raw.reason ?? '',
    candidates: (raw.found ?? []).map(toEntryRef),
  });
}

/**
 * Загружает результат сверки (link_issues.json) в локальную базу.
 * Предыдущая сверка проекта заменяется целиком.
 */
export async function importLinkCheck(
  projectId: string,
  payload: LinkIssuesPayload,
  fileName: string,
): Promise<void> {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Файл сверки имеет неверный формат.');
  }

  const broken = Array.isArray(payload.broken_links) ? payload.broken_links : [];
  const ambiguous = Array.isArray(payload.ambiguous_links) ? payload.ambiguous_links : [];
  const unused = Array.isArray(payload.unused_sources) ? payload.unused_sources : [];
  const used = Array.isArray(payload.used_sources) ? payload.used_sources : [];

  if (broken.length === 0 && ambiguous.length === 0 && unused.length === 0) {
    throw new Error('В файле нет замечаний сверки: проверьте, что выбран link_issues.json.');
  }

  // Полный перечень записей списка: используемые + неиспользуемые.
  const sourcesByIndex = new Map<number, BibEntryRef>();
  for (const raw of [...used, ...unused]) {
    const ref = toEntryRef(raw);
    if (ref.index > 0 && !sourcesByIndex.has(ref.index)) {
      sourcesByIndex.set(ref.index, ref);
    }
  }
  const sources = [...sourcesByIndex.values()].sort((a, b) => a.index - b.index);

  const run = makeCheckRun({
    projectId,
    fileName,
    summary: payload.summary ?? {},
    sources,
  });

  const issues = [
    ...broken.map((raw) => makeLinkIssue(projectId, run.id, 'broken_link', raw)),
    ...ambiguous.map((raw) => makeLinkIssue(projectId, run.id, 'ambiguous_link', raw)),
    ...unused.map((raw) =>
      makeCheckIssue({
        projectId,
        runId: run.id,
        kind: 'unused_source' as CheckIssueKind,
        entryIndex: raw.index ?? null,
        context: raw.text ?? '',
        reason: raw.reason ?? '',
        candidates: [],
      }),
    ),
  ];

  await db.transaction('rw', db.checkRuns, db.checks, async () => {
    const oldRuns = await db.checkRuns.where('projectId').equals(projectId).primaryKeys();
    await db.checks.where('projectId').equals(projectId).delete();
    await db.checkRuns.bulkDelete(oldRuns);
    await db.checkRuns.add(run);
    await db.checks.bulkAdd(issues);
  });
}

export async function updateCheckIssue(
  issueId: string,
  patch: Partial<Pick<CheckIssue, 'status' | 'note' | 'entryIndex'>>,
): Promise<void> {
  await db.checks.update(issueId, patch);
}

/** Ручной разбор: замечание считается разобранным, при необходимости с привязкой к записи. */
export async function resolveCheckIssue(
  issueId: string,
  entryIndex?: number | null,
): Promise<void> {
  await db.checks.update(issueId, {
    status: 'resolved',
    ...(entryIndex !== undefined ? { entryIndex } : {}),
  });
}

export async function ignoreCheckIssue(issueId: string): Promise<void> {
  await db.checks.update(issueId, { status: 'ignored' });
}

export async function reopenCheckIssue(issueId: string): Promise<void> {
  await db.checks.update(issueId, { status: 'open' });
}

export async function clearCheckRun(projectId: string): Promise<void> {
  await db.transaction('rw', db.checkRuns, db.checks, async () => {
    const runs = await db.checkRuns.where('projectId').equals(projectId).primaryKeys();
    await db.checks.where('projectId').equals(projectId).delete();
    await db.checkRuns.bulkDelete(runs);
  });
}

// ---------------------------------------------------------------------------
// Карта документа: контракты разделов (вариант B)
// ---------------------------------------------------------------------------

/** Возвращает контракт раздела, создавая пустой при первом обращении. */
export async function ensureContract(
  projectId: string,
  sectionId: string,
): Promise<SectionContract> {
  const existing = await db.contracts.where('sectionId').equals(sectionId).first();
  if (existing) return existing;
  const contract = makeContract({ projectId, sectionId });
  await db.contracts.add(contract);
  return contract;
}

export async function saveContract(
  contractId: string,
  patch: Partial<Pick<SectionContract, 'goal' | 'thesis' | 'promises' | 'terms' | 'dependsOn' | 'approved'>>,
): Promise<void> {
  await db.contracts.update(contractId, { ...patch, updatedAt: Date.now() });
}

// ---------------------------------------------------------------------------
// Реестр утверждений (вариант A)
// ---------------------------------------------------------------------------

export async function createClaim(projectId: string, init: Omit<ClaimInit, 'projectId'>): Promise<Claim> {
  const claim = makeClaim({ ...init, projectId });
  await db.claims.add(claim);
  return claim;
}

export async function updateClaim(
  claimId: string,
  patch: Partial<Pick<Claim, 'text' | 'kind' | 'status' | 'sectionId' | 'paragraph' | 'quoteIds' | 'links'>>,
): Promise<void> {
  await db.claims.update(claimId, patch);
}

export async function deleteClaim(claimId: string): Promise<void> {
  await db.transaction('rw', db.claims, async () => {
    await db.claims.delete(claimId);
    // Удаляем связи, ведущие на удалённое утверждение.
    const all = await db.claims.toArray();
    await db.claims.bulkPut(
      all.map((claim) => ({
        ...claim,
        links: (claim.links ?? []).filter((link) => link.targetId !== claimId),
      })),
    );
  });
}

// ---------------------------------------------------------------------------
// Шлюз: прогон проверок логической целостности (вариант C)
// ---------------------------------------------------------------------------

/** Собирает данные проекта, прогоняет правила и сохраняет снимок прогона. */
export async function runLogicCheck(
  projectId: string,
  trigger: LogicRunTrigger = 'manual',
): Promise<LogicRun> {
  const [project, sections, variants, contracts, claims, quotes, plans, work] =
    await Promise.all([
      db.projects.get(projectId),
      db.sections.where('projectId').equals(projectId).sortBy('order'),
      db.variants.where('projectId').equals(projectId).toArray(),
      db.contracts.where('projectId').equals(projectId).toArray(),
      db.claims.where('projectId').equals(projectId).toArray(),
      db.quotes.where('projectId').equals(projectId).toArray(),
      db.sectionPlans.where('projectId').equals(projectId).toArray(),
      db.workSettings.where('projectId').equals(projectId).first(),
    ]);

  if (!project) throw new Error('Проект не найден.');

  const findings = evaluateLogic({
    project,
    sections,
    variants,
    contracts,
    claims,
    quotes,
    plans,
    tolerancePct: work?.tolerancePct,
  });
  const run = makeLogicRun(projectId, 'весь проект', findings, trigger);

  const now = Date.now();
  await db.transaction('rw', db.logicRuns, db.sections, async () => {
    await db.logicRuns.add(run);
    await db.sections.bulkPut(sections.map((section) => ({ ...section, checkedAt: now })));
  });

  return run;
}

export async function clearLogicRuns(projectId: string): Promise<void> {
  const keys = await db.logicRuns.where('projectId').equals(projectId).primaryKeys();
  await db.logicRuns.bulkDelete(keys);
}

// ---------------------------------------------------------------------------
// Ассистент (LLM)
// ---------------------------------------------------------------------------

/** Сохраняет профиль проекта: исследовательский вопрос, глоссарий, стилевой профиль, объём. */
export async function saveProjectProfile(
  projectId: string,
  patch: Partial<
    Pick<Project, 'researchQuestion' | 'glossary' | 'styleGuide' | 'targetVolume'>
  >,
): Promise<void> {
  await db.projects.update(projectId, { ...patch, updatedAt: Date.now() });
}

/** Сохраняет настройки подключения модели (ключ остаётся только в этом браузере). */
export async function saveAssistantSettings(
  patch: Partial<AssistantSettings>,
): Promise<AssistantSettings> {
  const current = (await db.settings.get('assistant')) ?? makeAssistantSettings();
  const next: AssistantSettings = {
    ...current,
    ...patch,
    id: 'assistant',
    updatedAt: Date.now(),
  };
  await db.settings.put(next);
  return next;
}

/** Записывает обращение к модели в историю. */
export async function logAssistantRun(init: AssistantRunInit): Promise<AssistantRun> {
  const run = makeAssistantRun(init);
  await db.assistantRuns.add(run);
  return run;
}

/** Помечает прогон как применённый (к нему создана версия текста). */
export async function markAssistantRunApplied(
  runId: string,
  variantId: string,
): Promise<void> {
  await db.assistantRuns.update(runId, { appliedVariantId: variantId });
}

/**
 * Создаёт новую версию раздела из ответа модели.
 * Текущий текст не затирается, раздел помечается как требующий проверки.
 */
export async function createVariantFromAssistant(params: {
  projectId: string;
  sectionId: string;
  text: string;
  model: string;
  prompt: string;
  runId?: string | null;
}): Promise<TextVariant> {
  await assertSectionEditable(params.sectionId);
  const variants = await db.variants.where('sectionId').equals(params.sectionId).toArray();
  const latest = variants.reduce<TextVariant | undefined>(
    (max, variant) => (!max || variant.version > max.version ? variant : max),
    undefined,
  );

  const variant = makeVariant({
    projectId: params.projectId,
    sectionId: params.sectionId,
    version: nextVersionOf(variants),
    text: params.text,
    parentVariantId: latest?.id ?? null,
  });
  variant.model = params.model;
  variant.prompt = params.prompt;

  await db.variants.add(variant);
  await touchSectionContent(params.sectionId);
  if (params.runId) {
    await db.assistantRuns.update(params.runId, { appliedVariantId: variant.id });
  }
  return variant;
}

/** Добавляет в реестр утверждения, извлечённые моделью (после подтверждения). */
export async function addExtractedClaims(
  projectId: string,
  sectionId: string | null,
  items: { text: string; kind?: ClaimKind }[],
): Promise<Claim[]> {
  const created: Claim[] = [];
  for (const item of items) {
    const text = item.text?.trim();
    if (!text) continue;
    const claim = makeClaim({
      projectId,
      sectionId,
      text,
      kind: item.kind ?? 'thesis',
    });
    await db.claims.add(claim);
    created.push(claim);
  }
  return created;
}

// ---------------------------------------------------------------------------
// Инструкции ассистента
// ---------------------------------------------------------------------------

/**
 * Создаёт шаблонные инструкции, если у проекта их ещё нет (однократно).
 * Выполняется в транзакции, чтобы двойной вызов эффекта (StrictMode) не создал дубли.
 */
export async function ensureInstructions(projectId: string): Promise<void> {
  await db.transaction('rw', db.instructions, async () => {
    const existing = await db.instructions.where('projectId').equals(projectId).toArray();

    // Убираем точные дубли, если они успели появиться.
    const seen = new Map<string, AssistantInstruction>();
    const duplicates: string[] = [];
    for (const item of existing) {
      const key = [item.scope, item.action ?? '', item.sectionId ?? '', item.title, item.body].join('|');
      if (seen.has(key)) duplicates.push(item.id);
      else seen.set(key, item);
    }
    if (duplicates.length > 0) await db.instructions.bulkDelete(duplicates);

    if (existing.length - duplicates.length > 0) return;

    const items = DEFAULT_INSTRUCTIONS.map((tpl) =>
      makeInstruction({
        projectId,
        scope: tpl.scope,
        action: tpl.action ?? null,
        title: tpl.title,
        body: tpl.body,
        order: tpl.order,
      }),
    );
    await db.instructions.bulkAdd(items);
  });
}

/** Сохраняет инструкцию (новую или существующую). */
export async function saveInstruction(
  projectId: string,
  patch: Partial<AssistantInstruction> & { id?: string },
): Promise<AssistantInstruction> {
  if (patch.id) {
    const current = await db.instructions.get(patch.id);
    if (!current) throw new Error('Инструкция не найдена.');
    const next: AssistantInstruction = {
      ...current,
      ...patch,
      id: current.id,
      projectId,
      updatedAt: Date.now(),
    };
    await db.instructions.put(next);
    return next;
  }
  const created = makeInstruction({
    projectId,
    scope: patch.scope ?? 'global',
    action: patch.action ?? null,
    sectionId: patch.sectionId ?? null,
    title: patch.title ?? 'Новая инструкция',
    body: patch.body ?? '',
    enabled: patch.enabled ?? true,
    order: patch.order ?? 0,
  });
  await db.instructions.add(created);
  return created;
}

/** Включает/выключает инструкцию. */
export async function toggleInstruction(id: string, enabled: boolean): Promise<void> {
  await db.instructions.update(id, { enabled, updatedAt: Date.now() });
}

/** Удаляет инструкцию. */
export async function deleteInstruction(id: string): Promise<void> {
  await db.instructions.delete(id);
}

/** Возвращает шаблонные инструкции (заменяет все текущие инструкции проекта). */
export async function resetInstructions(projectId: string): Promise<void> {
  const keys = await db.instructions.where('projectId').equals(projectId).primaryKeys();
  await db.instructions.bulkDelete(keys);
  await ensureInstructions(projectId);
}

/** Удаляет всю историю обращений к ассистенту по проекту. */
export async function clearAssistantRuns(projectId: string): Promise<void> {
  const keys = await db.assistantRuns.where('projectId').equals(projectId).primaryKeys();
  await db.assistantRuns.bulkDelete(keys);
}

// ---------------------------------------------------------------------------
// План подраздела: объёмы пунктов в страницах (загружается пользователем)
// ---------------------------------------------------------------------------

export interface SectionPlanDraft {
  projectId: string;
  sectionId: string;
  /** Номер параграфа («2.1»). */
  sectionCode?: string;
  items: SectionPlanItem[];
  /** Методы, применяемые в параграфе. */
  methods?: string[];
  wordsPerPage: number;
  maxPages: number | null;
  sourceFileName: string;
}

/** Сохраняет план подраздела (один на раздел; существующий заменяется). */
export async function saveSectionPlan(draft: SectionPlanDraft): Promise<SectionPlan> {
  const existing = await db.sectionPlans.where('sectionId').equals(draft.sectionId).first();
  const now = Date.now();
  const plan: SectionPlan = existing
    ? { ...existing, ...draft, updatedAt: now }
    : { id: newId(), ...draft, createdAt: now, updatedAt: now };
  await db.sectionPlans.put(plan);
  return plan;
}

/** Удаляет план подраздела. */
export async function deleteSectionPlan(sectionId: string): Promise<void> {
  await db.sectionPlans.where('sectionId').equals(sectionId).delete();
}

// ---------------------------------------------------------------------------
// Параметры работы: вид, формат, объём, нумерация, ручная структура
// ---------------------------------------------------------------------------

/** Настройки работы проекта; при первом обращении создаются по умолчанию. */
export async function ensureWorkSettings(projectId: string): Promise<WorkSettings> {
  const existing = await db.workSettings.where('projectId').equals(projectId).first();
  if (existing) return existing;
  const created = makeWorkSettings(projectId);
  await db.workSettings.put(created);
  return created;
}

export async function saveWorkSettings(
  settings: WorkSettings,
): Promise<WorkSettings> {
  const next: WorkSettings = { ...settings, updatedAt: Date.now() };
  await db.workSettings.put(next);
  return next;
}

export interface CreateStructureResult {
  chapters: number;
  paragraphs: number;
}

/**
 * Создаёт разделы по ручной структуре работы: главы («Глава N. Название»)
 * и параграфы («N.M. Название») с parentId на главу. Существующие разделы
 * с такими названиями не дублируются. Планы подразделов не создаются.
 */
export async function createSectionsFromStructure(
  projectId: string,
  structure: WorkStructureChapter[],
): Promise<CreateStructureResult> {
  const existing = await db.sections.where('projectId').equals(projectId).toArray();
  const byTitle = new Map(existing.map((section) => [section.title.trim(), section]));
  let order = existing.reduce((max, section) => Math.max(max, section.order), -1);
  let chapters = 0;
  let paragraphs = 0;

  const toAddSections: Section[] = [];
  const toAddVariants: TextVariant[] = [];
  const now = Date.now();

  for (let ci = 0; ci < structure.length; ci += 1) {
    const chapter = structure[ci];
    if (!chapter.title.trim()) continue;
    const chapterText = workChapterTitle(ci, chapter.title);
    let chapterSection = byTitle.get(chapterText);

    if (!chapterSection) {
      chapterSection = makeSection(projectId, ++order, chapterText);
      chapterSection.contentUpdatedAt = now;
      byTitle.set(chapterText, chapterSection);
      toAddSections.push(chapterSection);
      toAddVariants.push(
        makeVariant({ projectId, sectionId: chapterSection.id, text: '' }),
      );
      chapters += 1;
    }

    for (let pi = 0; pi < chapter.paragraphs.length; pi += 1) {
      const paragraph = chapter.paragraphs[pi];
      if (!paragraph.title.trim()) continue;
      const paragraphText = workParagraphTitle(ci, pi, paragraph.title);
      if (byTitle.has(paragraphText)) continue;
      const section = makeSection(projectId, ++order, paragraphText);
      section.parentId = chapterSection.id;
      section.contentUpdatedAt = now;
      byTitle.set(paragraphText, section);
      toAddSections.push(section);
      toAddVariants.push(makeVariant({ projectId, sectionId: section.id, text: '' }));
      paragraphs += 1;
    }
  }

  if (toAddSections.length > 0) {
    await db.transaction('rw', db.sections, db.variants, async () => {
      await db.sections.bulkAdd(toAddSections);
      await db.variants.bulkAdd(toAddVariants);
    });
  }

  return { chapters, paragraphs };
}

export interface ApplyWorkSettingsResult {
  plansUpdated: number;
  minWords: number;
  maxWords: number;
  paragraphs: number;
}

/**
 * Применяет параметры работы к существующим данным: пересчитывает «слов на
 * страницу» во всех планах подразделов и средний объём параграфа для ассистента.
 */
export async function applyWorkSettingsToData(
  projectId: string,
  settings: WorkSettings,
): Promise<ApplyWorkSettingsResult> {
  const wpp = effectiveWordsPerPage(settings.format);
  const plans = await db.sectionPlans.where('projectId').equals(projectId).toArray();
  let plansUpdated = 0;
  for (const plan of plans) {
    if (plan.wordsPerPage !== wpp) {
      await db.sectionPlans.update(plan.id, { wordsPerPage: wpp, updatedAt: Date.now() });
      plansUpdated += 1;
    }
  }

  // Средний объём параграфа: целевые слова / (главы × параграфы) или по планам.
  let paragraphs = 0;
  let wordsPerParagraph = 0;
  const chapterCount = settings.chapters ?? 0;
  const perChapter = settings.paragraphsPerChapter ?? 0;
  if (settings.targetWords && chapterCount > 0 && perChapter > 0) {
    paragraphs = chapterCount * perChapter;
    wordsPerParagraph = Math.round(settings.targetWords / paragraphs);
  } else if (settings.targetPages && chapterCount > 0 && perChapter > 0) {
    paragraphs = chapterCount * perChapter;
    wordsPerParagraph = Math.round((settings.targetPages * wpp) / paragraphs);
  }

  if (wordsPerParagraph > 0) {
    const tolerance = Math.max(0, Math.min(50, settings.tolerancePct)) / 100;
    const minWords = Math.max(50, Math.round((wordsPerParagraph * (1 - tolerance)) / 10) * 10);
    const maxWords = Math.max(minWords, Math.round((wordsPerParagraph * (1 + tolerance)) / 10) * 10);
    const count = Math.max(2, Math.min(20, settings.paragraphsPerChapter ?? 6));
    await saveAssistantSettings({ minWords, maxWords, paragraphs: count });
    return { plansUpdated, minWords, maxWords, paragraphs: count };
  }

  return { plansUpdated, minWords: 0, maxWords: 0, paragraphs: 0 };
}
