import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { TextVariant } from './types';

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
