import type { Source } from '../db/types';

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Подпись источника: «Иванов И. И., 2024» либо «б.г.» без года. */
export function sourceLabel(source: Pick<Source, 'authors' | 'year'> | undefined): string {
  if (!source) return 'источник удалён';
  return `${source.authors}, ${source.year ?? 'б.г.'}`;
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('ru-RU');
}

export function textStats(text: string): { chars: number; words: number } {
  const trimmed = text.trim();
  return {
    chars: trimmed.length,
    words: trimmed ? trimmed.split(/\s+/).length : 0,
  };
}
