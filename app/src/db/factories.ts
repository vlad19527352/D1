import { newId } from './db';
import type { Quote, Section, Source, SourceKind, TextVariant } from './types';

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
