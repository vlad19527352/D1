import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { makeAssistantSettings } from './factories';
import type {
  AssistantInstruction,
  AssistantRun,
  AssistantSettings,
  CheckIssue,
  CheckRun,
  LogicRun,
  SectionPlan,
  TextVariant,
  WorkSettings,
} from './types';

export interface ProjectCounts {
  sections: number;
  variants: number;
  sources: number;
  quotes: number;
  claims: number;
}

export async function projectCounts(projectId: string): Promise<ProjectCounts> {
  const [sections, variants, sources, quotes, claims] = await Promise.all([
    db.sections.where('projectId').equals(projectId).count(),
    db.variants.where('projectId').equals(projectId).count(),
    db.sources.where('projectId').equals(projectId).count(),
    db.quotes.where('projectId').equals(projectId).count(),
    db.claims.where('projectId').equals(projectId).count(),
  ]);
  return { sections, variants, sources, quotes, claims };
}

export function useProjectCounts(projectId: string) {
  return useLiveQuery(() => projectCounts(projectId), [projectId]);
}

export function useSections(projectId: string) {
  return useLiveQuery(
    () => db.sections.where('projectId').equals(projectId).sortBy('order'),
    [projectId],
  );
}

export function useSectionVariants(sectionId: string | null) {
  return useLiveQuery(
    async (): Promise<TextVariant[]> =>
      sectionId ? db.variants.where('sectionId').equals(sectionId).sortBy('version') : [],
    [sectionId],
  );
}

/** Все варианты текстов проекта: нужны для экспорта раздела вместе с подразделами. */
export function useProjectVariants(projectId: string) {
  return useLiveQuery(
    () => db.variants.where('projectId').equals(projectId).toArray(),
    [projectId],
  );
}

export function useProjectSources(projectId: string) {
  return useLiveQuery(
    () => db.sources.where('projectId').equals(projectId).sortBy('authors'),
    [projectId],
  );
}

export function useProjectQuotes(projectId: string) {
  return useLiveQuery(
    () => db.quotes.where('projectId').equals(projectId).reverse().sortBy('createdAt'),
    [projectId],
  );
}

export function useCitedSourceIds(projectId: string) {
  return useLiveQuery(async () => {
    const quotes = await db.quotes.where('projectId').equals(projectId).toArray();
    return new Set(quotes.map((quote) => quote.sourceId));
  }, [projectId]);
}

export function useCheckRun(projectId: string) {
  return useLiveQuery(
    async (): Promise<CheckRun | undefined> => {
      const runs = await db.checkRuns.where('projectId').equals(projectId).toArray();
      if (runs.length === 0) return undefined;
      return runs.sort((a, b) => b.createdAt - a.createdAt)[0];
    },
    [projectId],
  );
}

export function useCheckIssues(projectId: string) {
  return useLiveQuery(
    () => db.checks.where('projectId').equals(projectId).sortBy('createdAt'),
    [projectId],
  );
}

export interface CheckCounts {
  total: number;
  open: number;
  resolved: number;
  ignored: number;
  broken: number;
  ambiguous: number;
  unused: number;
}

export function useCheckCounts(projectId: string) {
  return useLiveQuery(async (): Promise<CheckCounts> => {
    const issues: CheckIssue[] = await db.checks.where('projectId').equals(projectId).toArray();
    return {
      total: issues.length,
      open: issues.filter((i) => i.status === 'open').length,
      resolved: issues.filter((i) => i.status === 'resolved').length,
      ignored: issues.filter((i) => i.status === 'ignored').length,
      broken: issues.filter((i) => i.kind === 'broken_link').length,
      ambiguous: issues.filter((i) => i.kind === 'ambiguous_link').length,
      unused: issues.filter((i) => i.kind === 'unused_source').length,
    };
  }, [projectId]);
}

export function useContracts(projectId: string) {
  return useLiveQuery(
    () => db.contracts.where('projectId').equals(projectId).toArray(),
    [projectId],
  );
}

export function useClaims(projectId: string) {
  return useLiveQuery(
    () => db.claims.where('projectId').equals(projectId).reverse().sortBy('createdAt'),
    [projectId],
  );
}

export function useLogicRuns(projectId: string) {
  return useLiveQuery(
    async (): Promise<LogicRun[]> => {
      const runs = await db.logicRuns.where('projectId').equals(projectId).toArray();
      return runs.sort((a, b) => b.createdAt - a.createdAt);
    },
    [projectId],
  );
}

/** Последний (актуальный) прогон логических проверок. */
export function useLatestLogicRun(projectId: string): LogicRun | undefined {
  const runs = useLogicRuns(projectId);
  return runs && runs.length > 0 ? runs[0] : undefined;
}

/** Настройки ассистента; если не сохранены — значения по умолчанию (gpt-4o-mini). */
export function useAssistantSettings() {
  return useLiveQuery(async (): Promise<AssistantSettings> => {
    const stored = await db.settings.get('assistant');
    return stored ?? makeAssistantSettings();
  }, []);
}

/** Текущий проект (тема, исследовательский вопрос, глоссарий, стилевой профиль). */
export function useProject(projectId: string) {
  return useLiveQuery(() => db.projects.get(projectId), [projectId]);
}

/** Инструкции ассистента проекта (сначала глобальные, потом по действиям/разделам). */
export function useInstructions(projectId: string) {
  return useLiveQuery(
    async (): Promise<AssistantInstruction[]> => {
      const items = await db.instructions.where('projectId').equals(projectId).toArray();
      return items.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    },
    [projectId],
  );
}

/** История обращений к ассистенту по проекту (свежие сверху). */
export function useAssistantRuns(projectId: string) {
  return useLiveQuery(
    async (): Promise<AssistantRun[]> => {
      const runs = await db.assistantRuns.where('projectId').equals(projectId).toArray();
      return runs.sort((a, b) => b.createdAt - a.createdAt);
    },
    [projectId],
  );
}

/** План подраздела (если загружен). */
export function useSectionPlan(sectionId: string | null) {
  return useLiveQuery(
    async (): Promise<SectionPlan | undefined> =>
      sectionId ? db.sectionPlans.where('sectionId').equals(sectionId).first() : undefined,
    [sectionId],
  );
}

/** Все планы подразделов проекта. */
export function useSectionPlans(projectId: string) {
  return useLiveQuery(
    () => db.sectionPlans.where('projectId').equals(projectId).toArray(),
    [projectId],
  );
}

/** Параметры работы проекта (вид, формат, объём, нумерация, структура). */
export function useWorkSettings(projectId: string) {
  return useLiveQuery(
    async (): Promise<WorkSettings | undefined> =>
      db.workSettings.where('projectId').equals(projectId).first(),
    [projectId],
  );
}
