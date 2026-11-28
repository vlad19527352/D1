import { db } from './db';
import {
  makeQuote,
  makeSection,
  makeSource,
  makeVariant,
  nextOrderOf,
  nextVersionOf,
  type SourceDraft,
} from './factories';
import type { Section, Source, TextVariant } from './types';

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
  const variants = await db.variants.where('sectionId').equals(source.sectionId).toArray();
  const variant = makeVariant({
    projectId: source.projectId,
    sectionId: source.sectionId,
    version: nextVersionOf(variants),
    text: source.text,
    parentVariantId: source.id,
  });
  await db.variants.add(variant);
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
  const variants = await db.variants.where('sectionId').equals(params.sectionId).toArray();
  const variant = makeVariant({ ...params, version: nextVersionOf(variants) });
  await db.variants.add(variant);
  return variant;
}

export async function saveVariantText(variantId: string, text: string): Promise<void> {
  await db.variants.update(variantId, { text, updatedAt: Date.now() });
}

export async function updateVariantStatus(
  variantId: string,
  status: TextVariant['status'],
): Promise<void> {
  await db.variants.update(variantId, { status });
}

export async function saveSectionTitle(sectionId: string, title: string): Promise<void> {
  await db.sections.update(sectionId, { title });
}

export async function deleteSectionCascade(sectionId: string): Promise<void> {
  await db.transaction('rw', db.sections, db.variants, db.quotes, db.claims, async () => {
    await db.variants.where('sectionId').equals(sectionId).delete();
    await db.sections.delete(sectionId);
  });
}

export async function createSource(projectId: string, draft: SourceDraft): Promise<Source> {
  const source = makeSource(projectId, draft);
  await db.sources.add(source);
  return source;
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
