import { newId } from './db';
import type {
  AssistantAction,
  AssistantInstruction,
  AssistantRun,
  AssistantRunStatus,
  AssistantSettings,
  BibEntryRef,
  CheckIssue,
  CheckIssueKind,
  CheckIssueStatus,
  CheckRun,
  Claim,
  ClaimKind,
  ClaimLink,
  LogicFinding,
  LogicRun,
  LogicRunTrigger,
  Quote,
  Section,
  SectionContract,
  Source,
  SourceKind,
  TextVariant,
} from './types';

export function nextOrderOf(sections: Section[]): number {
  return sections.reduce((max, section) => Math.max(max, section.order), -1) + 1;
}

export function nextVersionOf(variants: TextVariant[]): number {
  return variants.reduce((max, variant) => Math.max(max, variant.version), 0) + 1;
}

export function makeSection(projectId: string, order: number, title = ''): Section {
  return {
    id: newId(),
    projectId,
    parentId: null,
    title,
    order,
    createdAt: Date.now(),
  };
}

export interface ContractInit {
  projectId: string;
  sectionId: string;
  goal?: string;
  thesis?: string;
  promises?: string[];
  terms?: string[];
  dependsOn?: string[];
  approved?: boolean;
}

/** Пустой контракт раздела: карта документа (вариант B). */
export function makeContract(init: ContractInit): SectionContract {
  return {
    id: newId(),
    projectId: init.projectId,
    sectionId: init.sectionId,
    goal: init.goal ?? '',
    thesis: init.thesis ?? '',
    promises: init.promises ?? [],
    terms: init.terms ?? [],
    dependsOn: init.dependsOn ?? [],
    approved: init.approved ?? false,
    updatedAt: Date.now(),
  };
}

export interface ClaimInit {
  projectId: string;
  text: string;
  kind?: ClaimKind;
  variantId?: string | null;
  sectionId?: string | null;
  paragraph?: number | null;
  quoteIds?: string[];
  links?: ClaimLink[];
}

/** Утверждение реестра (вариант A). */
export function makeClaim(init: ClaimInit): Claim {
  return {
    id: newId(),
    projectId: init.projectId,
    variantId: init.variantId ?? null,
    text: init.text.trim(),
    kind: init.kind ?? 'thesis',
    quoteIds: init.quoteIds ?? [],
    status: 'unverified',
    createdAt: Date.now(),
    sectionId: init.sectionId ?? null,
    paragraph: init.paragraph ?? null,
    links: init.links ?? [],
  };
}

/** Снимок прогона логических проверок (шлюз варианта C). */
export function makeLogicRun(
  projectId: string,
  scope: string,
  findings: LogicFinding[],
  trigger: LogicRunTrigger = 'manual',
): LogicRun {
  return {
    id: newId(),
    projectId,
    createdAt: Date.now(),
    scope,
    trigger,
    findings,
  };
}

export interface VariantInit {
  projectId: string;
  sectionId: string;
  version?: number;
  text?: string;
  parentVariantId?: string | null;
  importedFrom?: string;
}

export function makeVariant(init: VariantInit): TextVariant {
  const now = Date.now();
  return {
    id: newId(),
    projectId: init.projectId,
    sectionId: init.sectionId,
    version: init.version ?? 1,
    text: init.text ?? '',
    status: 'draft',
    model: '',
    prompt: '',
    parentVariantId: init.parentVariantId ?? null,
    ...(init.importedFrom ? { importedFrom: init.importedFrom } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export interface SourceDraft {
  authors: string;
  year: string;
  title: string;
  container: string;
  doi: string;
  url: string;
  kind: SourceKind;
  language: string;
}

export function makeSource(projectId: string, draft: SourceDraft): Source {
  return {
    id: newId(),
    projectId,
    authors: draft.authors.trim(),
    year: draft.year ? Number(draft.year) : null,
    title: draft.title.trim(),
    container: draft.container.trim(),
    doi: draft.doi.trim(),
    url: draft.url.trim(),
    kind: draft.kind,
    language: draft.language,
    verification: 'unverified',
    bibtex: '',
    notes: '',
    createdAt: Date.now(),
  };
}

export interface QuoteInit {
  projectId: string;
  sourceId: string;
  text: string;
  page?: string;
  tag?: string;
  variantId?: string | null;
}

export function makeQuote(init: QuoteInit): Quote {
  return {
    id: newId(),
    projectId: init.projectId,
    sourceId: init.sourceId,
    page: (init.page ?? '').trim(),
    text: init.text.trim(),
    translation: '',
    tag: (init.tag ?? '').trim(),
    variantId: init.variantId ?? null,
    claimId: null,
    createdAt: Date.now(),
  };
}

export interface CheckRunInit {
  projectId: string;
  fileName: string;
  summary: Record<string, unknown>;
  sources: BibEntryRef[];
}

export function makeCheckRun(init: CheckRunInit): CheckRun {
  return {
    id: newId(),
    projectId: init.projectId,
    fileName: init.fileName,
    summary: init.summary,
    sources: init.sources,
    createdAt: Date.now(),
  };
}

export interface CheckIssueInit {
  projectId: string;
  runId: string;
  kind: CheckIssueKind;
  section?: string;
  paragraph?: number | null;
  shown?: string;
  number?: number | null;
  url?: string;
  context?: string;
  reason?: string;
  candidates?: BibEntryRef[];
  entryIndex?: number | null;
  status?: CheckIssueStatus;
  note?: string;
}

export function makeCheckIssue(init: CheckIssueInit): CheckIssue {
  return {
    id: newId(),
    projectId: init.projectId,
    runId: init.runId,
    kind: init.kind,
    section: init.section ?? '',
    paragraph: init.paragraph ?? null,
    shown: init.shown ?? '',
    number: init.number ?? null,
    url: init.url ?? '',
    context: init.context ?? '',
    reason: init.reason ?? '',
    candidates: init.candidates ?? [],
    entryIndex: init.entryIndex ?? null,
    status: init.status ?? 'open',
    note: init.note ?? '',
    createdAt: Date.now(),
  };
}

// --- Ассистент -------------------------------------------------------------

/** Настройки по умолчанию: OpenAI-совместимый API, модель gpt-4o-mini. */
export function makeAssistantSettings(
  init: Partial<AssistantSettings> = {},
): AssistantSettings {
  return {
    id: 'assistant',
    provider: 'openai',
    model: 'gpt-4o-mini',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    temperature: 0.3,
    // 6000 токенов — чтобы параграф 1000–1500 слов не обрезался по лимиту ответа.
    maxTokens: 6000,
    criticEnabled: false,
    minWords: 1000,
    maxWords: 1500,
    paragraphs: 6,
    updatedAt: Date.now(),
    ...init,
  };
}

export interface InstructionInit {
  projectId: string;
  scope: AssistantInstruction['scope'];
  title: string;
  body: string;
  action?: AssistantAction | null;
  sectionId?: string | null;
  enabled?: boolean;
  order?: number;
}

export function makeInstruction(init: InstructionInit): AssistantInstruction {
  return {
    id: newId(),
    projectId: init.projectId,
    scope: init.scope,
    action: init.action ?? null,
    sectionId: init.sectionId ?? null,
    title: init.title,
    body: init.body,
    enabled: init.enabled ?? true,
    order: init.order ?? 0,
    updatedAt: Date.now(),
  };
}

export interface AssistantRunInit {
  projectId: string;
  sectionId?: string | null;
  action: AssistantAction;
  model: string;
  prompt: string;
  response?: string;
  status?: AssistantRunStatus;
  error?: string;
  tokens?: { prompt: number; completion: number } | null;
}

export function makeAssistantRun(init: AssistantRunInit): AssistantRun {
  return {
    id: newId(),
    projectId: init.projectId,
    sectionId: init.sectionId ?? null,
    action: init.action,
    model: init.model,
    prompt: init.prompt,
    response: init.response ?? '',
    status: init.status ?? 'done',
    error: init.error ?? '',
    tokens: init.tokens ?? null,
    appliedVariantId: null,
    createdAt: Date.now(),
  };
}
