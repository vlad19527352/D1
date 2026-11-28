import type { SourceKind, VariantStatus } from '../db/types';

export const VARIANT_STATUS_LABEL: Record<VariantStatus, string> = {
  draft: 'черновик',
  review: 'на ревью',
  approved: 'утверждён',
  archived: 'архив',
};

export const VARIANT_STATUS_TONE: Record<VariantStatus, 'neutral' | 'warn' | 'ok'> = {
  draft: 'neutral',
  review: 'warn',
  approved: 'ok',
  archived: 'neutral',
};

export const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  article: 'статья',
  book: 'книга',
  chapter: 'глава',
  thesis: 'диссертация',
  conference: 'конференция',
  report: 'отчёт',
  web: 'веб-источник',
};
