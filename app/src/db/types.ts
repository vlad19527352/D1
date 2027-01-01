export type Id = string;

export type VariantStatus = 'draft' | 'review' | 'approved' | 'archived';

/** Статус согласования раздела научным руководителем. */
export type SupervisorStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface Project {
  id: Id;
  title: string;
  researchQuestion: string;
  glossary: string;
  styleGuide: string;
  targetVolume: string;
  createdAt: number;
  updatedAt: number;
}

export interface Section {
  id: Id;
  projectId: Id;
  parentId: Id | null;
  title: string;
  order: number;
  createdAt: number;
  /** Время последнего изменения текста раздела (шлюз логической проверки). */
  contentUpdatedAt?: number;
  /** Время последней логической проверки раздела. */
  checkedAt?: number;
  /** Статус согласования раздела научным руководителем. */
  supervisorStatus?: SupervisorStatus;
  /** Примечание научного руководителя к разделу. */
  supervisorNote?: string;
  /** Время последнего изменения статуса согласования. */
  supervisorAt?: number;
}

export interface TextVariant {
  id: Id;
  projectId: Id;
  sectionId: Id;
  version: number;
  text: string;
  status: VariantStatus;
  model: string;
  prompt: string;
  parentVariantId: Id | null;
  importedFrom?: string;
  createdAt: number;
  updatedAt: number;
}

export type SourceKind = 'article' | 'book' | 'chapter' | 'thesis' | 'conference' | 'report' | 'web';
export type VerificationStatus = 'unverified' | 'verified' | 'not_found' | 'manual';

export interface Source {
  id: Id;
  projectId: Id;
  authors: string;
  year: number | null;
  title: string;
  container: string;
  doi: string;
  url: string;
  kind: SourceKind;
  language: string;
  verification: VerificationStatus;
  bibtex: string;
  notes: string;
  createdAt: number;
}

export interface Quote {
  id: Id;
  projectId: Id;
  sourceId: Id;
  page: string;
  text: string;
  translation: string;
  tag: string;
  variantId: Id | null;
  claimId: Id | null;
  createdAt: number;
}

export type ClaimKind = 'thesis' | 'argument' | 'fact' | 'counterargument';
export type ClaimStatus = 'unverified' | 'supported' | 'unsupported' | 'contradicted';

/** Тип связи между утверждениями (ребро графа аргументации). */
export type ClaimLinkRelation = 'supports' | 'refines' | 'contradicts' | 'follows';

export interface ClaimLink {
  targetId: Id;
  relation: ClaimLinkRelation;
}

export interface Claim {
  id: Id;
  projectId: Id;
  variantId: Id | null;
  text: string;
  kind: ClaimKind;
  quoteIds: Id[];
  status: ClaimStatus;
  createdAt: number;
  /** Раздел, к которому относится утверждение (если привязано). */
  sectionId?: Id | null;
  /** Номер абзаца внутри раздела (если известен). */
  paragraph?: number | null;
  /** Связи с другими утверждениями. */
  links?: ClaimLink[];
}

/** Контракт раздела: что раздел обязан раскрыть и как связан с другими. */
export interface SectionContract {
  id: Id;
  projectId: Id;
  sectionId: Id;
  /** Цель раздела. */
  goal: string;
  /** Главный тезис раздела. */
  thesis: string;
  /** Обещания раздела: что он обязуется раскрыть. */
  promises: string[];
  /** Термины, которые раздел вводит или использует. */
  terms: string[];
  /** Разделы, на которые этот раздел опирается (id разделов). */
  dependsOn: Id[];
  /** Признак: раздел утверждён научным руководителем. */
  approved: boolean;
  updatedAt: number;
}

export type FindingSeverity = 'info' | 'warn' | 'error';

export interface LogicFinding {
  id: Id;
  severity: FindingSeverity;
  rule: string;
  sectionId: Id | null;
  variantId: Id | null;
  claimId?: Id | null;
  message: string;
  excerpt: string;
}

/** Что запустило прогон: ручная кнопка или изменение текста (шлюз). */
export type LogicRunTrigger = 'manual' | 'change';

export interface LogicRun {
  id: Id;
  projectId: Id;
  createdAt: number;
  scope: string;
  trigger?: LogicRunTrigger;
  findings: LogicFinding[];
}

/** Вид замечания при сверке ссылок и списка литературы. */
export type CheckIssueKind = 'broken_link' | 'ambiguous_link' | 'unused_source';

/** Состояние ручного разбора замечания. */
export type CheckIssueStatus = 'open' | 'resolved' | 'ignored';

/** Краткая ссылка на запись списка литературы. */
export interface BibEntryRef {
  index: number;
  text: string;
  category: string;
  markers: string[];
  urls: string[];
}

/** Замечание сверки: ссылка без источника, неоднозначная ссылка или источник без ссылок. */
export interface CheckIssue {
  id: Id;
  projectId: Id;
  runId: Id;
  kind: CheckIssueKind;
  section: string;
  paragraph: number | null;
  shown: string;
  number: number | null;
  url: string;
  context: string;
  reason: string;
  candidates: BibEntryRef[];
  entryIndex: number | null;
  status: CheckIssueStatus;
  note: string;
  createdAt: number;
}

/** Результат одной загрузки данных сверки. */
export interface CheckRun {
  id: Id;
  projectId: Id;
  fileName: string;
  summary: Record<string, unknown>;
  sources: BibEntryRef[];
  createdAt: number;
}

// ---------------------------------------------------------------------------
// Ассистент (LLM)
// ---------------------------------------------------------------------------

export type AssistantProvider =
  | 'openai'
  | 'openrouter'
  | 'anthropic'
  | 'perplexity'
  | 'ollama'
  | 'custom';

/** Настройки подключения модели. Ключ хранится только в этом браузере (IndexedDB). */
export interface AssistantSettings {
  id: 'assistant';
  provider: AssistantProvider;
  model: string;
  apiKey: string;
  baseUrl: string;
  temperature: number;
  maxTokens: number;
  /** Ключи по провайдерам — чтобы переключение не теряло введённый ключ. */
  keys?: Partial<Record<AssistantProvider, string>>;
  /**
   * Нужен ли LLM-критик в шлюзе логической целостности.
   * По умолчанию false: шлюз работает только на правилах (без вызовов модели).
   */
  criticEnabled: boolean;
  /** Минимум слов в сгенерированном параграфе/разделе (по умолчанию 1000). */
  minWords?: number;
  /** Максимум слов в сгенерированном параграфе/разделе (по умолчанию 1500). */
  maxWords?: number;
  /** Сколько абзацев должно быть в разделе (по умолчанию 6). */
  paragraphs?: number;
  updatedAt: number;
}

/** Область действия инструкции ассистента. */
export type InstructionScope = 'global' | 'action' | 'section';

/**
 * Редактируемая инструкция ассистента.
 * Собирается в system-часть промпта в порядке order: global → action → section.
 */
export interface AssistantInstruction {
  id: Id;
  projectId: Id;
  scope: InstructionScope;
  /** Действие, к которому относится инструкция (для scope === 'action'). */
  action?: AssistantAction | null;
  /** Раздел, к которому относится инструкция (для scope === 'section'). */
  sectionId?: Id | null;
  title: string;
  body: string;
  enabled: boolean;
  order: number;
  updatedAt: number;
}

export type AssistantAction =
  | 'generate_section'
  | 'rewrite_paragraph'
  | 'pick_quotes'
  | 'critique'
  | 'extract_claims';

export type AssistantRunStatus = 'done' | 'error' | 'cancelled';

/** История обращений к модели: что отправили, что получили, что применили. */
export interface AssistantRun {
  id: Id;
  projectId: Id;
  sectionId: Id | null;
  action: AssistantAction;
  model: string;
  prompt: string;
  response: string;
  status: AssistantRunStatus;
  error: string;
  tokens: { prompt: number; completion: number } | null;
  appliedVariantId: Id | null;
  createdAt: number;
}
