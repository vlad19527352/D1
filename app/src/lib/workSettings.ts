import type { WorkFormat, WorkKind, WorkSettings } from '../db/types';
import { DEFAULT_WORDS_PER_PAGE } from './sectionPlan';

/**
 * Параметры научной работы: вид работы (пресеты), формат страницы,
 * целевые объёмы, глубина нумерации и ручная структура.
 */

export const WORK_KIND_LABEL: Record<WorkKind, string> = {
  dissertation: 'Диссертация (PhD / докторская)',
  vkr: 'ВКР (бакалавр / магистр)',
  coursework: 'Курсовая работа',
  referat: 'Реферат',
  article: 'Статья (ВАК / РИНЦ)',
  monograph: 'Монография',
};

/** Формат по умолчанию: A4, Times New Roman 14 pt, 1.5, поля 30/15/20/20 мм. */
export const DEFAULT_WORK_FORMAT: WorkFormat = {
  paper: 'A4',
  fontFamily: 'Times New Roman',
  fontSize: 14,
  lineSpacing: 1.5,
  marginLeft: 30,
  marginRight: 15,
  marginTop: 20,
  marginBottom: 20,
  align: 'both',
  firstLineIndent: 1.25,
  pageNumbers: true,
  wordsPerPage: null,
};

export const FONT_OPTIONS = ['Times New Roman', 'Arial', 'Calibri', 'Georgia'];

export interface WorkPreset {
  kind: WorkKind;
  description: string;
  format: WorkFormat;
  targetPages: number | null;
  chapters: number | null;
  paragraphsPerChapter: number | null;
  tolerancePct: number;
  numberingDepth: 2 | 3;
  requiredElements: WorkSettings['requiredElements'];
}

const BASE_ELEMENTS: WorkSettings['requiredElements'] = {
  intro: true,
  conclusion: true,
  bibliography: true,
  appendices: false,
};

/** Пресеты видов работ: подставляются при выборе вида. */
export const WORK_PRESETS: Record<WorkKind, WorkPreset> = {
  dissertation: {
    kind: 'dissertation',
    description: 'Главы и параграфы, глубокая нумерация, большой объём.',
    format: { ...DEFAULT_WORK_FORMAT },
    targetPages: 150,
    chapters: 4,
    paragraphsPerChapter: 4,
    tolerancePct: 10,
    numberingDepth: 3,
    requiredElements: { ...BASE_ELEMENTS, appendices: true },
  },
  vkr: {
    kind: 'vkr',
    description: 'Выпускная квалификационная работа: 2–3 главы, 50–80 стр.',
    format: { ...DEFAULT_WORK_FORMAT },
    targetPages: 60,
    chapters: 3,
    paragraphsPerChapter: 3,
    tolerancePct: 10,
    numberingDepth: 2,
    requiredElements: { ...BASE_ELEMENTS },
  },
  coursework: {
    kind: 'coursework',
    description: 'Курсовая: 2 главы, 25–35 стр.',
    format: { ...DEFAULT_WORK_FORMAT },
    targetPages: 30,
    chapters: 2,
    paragraphsPerChapter: 3,
    tolerancePct: 10,
    numberingDepth: 2,
    requiredElements: { ...BASE_ELEMENTS },
  },
  referat: {
    kind: 'referat',
    description: 'Реферат: 10–20 стр., без глав.',
    format: { ...DEFAULT_WORK_FORMAT },
    targetPages: 15,
    chapters: null,
    paragraphsPerChapter: null,
    tolerancePct: 10,
    numberingDepth: 2,
    requiredElements: { ...BASE_ELEMENTS },
  },
  article: {
    kind: 'article',
    description: 'Научная статья: 8–12 стр., без глав и параграфов.',
    format: { ...DEFAULT_WORK_FORMAT },
    targetPages: 10,
    chapters: null,
    paragraphsPerChapter: null,
    tolerancePct: 10,
    numberingDepth: 2,
    requiredElements: { intro: false, conclusion: true, bibliography: true, appendices: false },
  },
  monograph: {
    kind: 'monograph',
    description: 'Монография: большой объём, главы и параграфы.',
    format: { ...DEFAULT_WORK_FORMAT },
    targetPages: 250,
    chapters: 5,
    paragraphsPerChapter: 4,
    tolerancePct: 10,
    numberingDepth: 3,
    requiredElements: { ...BASE_ELEMENTS, appendices: true },
  },
};

/** Новые настройки работы по умолчанию (вид — диссертация). */
export function makeWorkSettings(projectId: string): WorkSettings {
  const preset = WORK_PRESETS.dissertation;
  return {
    id: `work-${projectId}`,
    projectId,
    kind: preset.kind,
    format: { ...preset.format },
    targetPages: preset.targetPages,
    targetWords: null,
    chapters: preset.chapters,
    paragraphsPerChapter: preset.paragraphsPerChapter,
    tolerancePct: preset.tolerancePct,
    requiredElements: { ...preset.requiredElements },
    numberingDepth: preset.numberingDepth,
    structure: [],
    updatedAt: Date.now(),
  };
}

/** Настройки по пресету (сохраняя структуру и ручные правки формата не трогаем). */
export function applyWorkPreset(settings: WorkSettings, kind: WorkKind): WorkSettings {
  const preset = WORK_PRESETS[kind];
  return {
    ...settings,
    kind,
    format: { ...preset.format },
    targetPages: preset.targetPages,
    targetWords: null,
    chapters: preset.chapters,
    paragraphsPerChapter: preset.paragraphsPerChapter,
    tolerancePct: preset.tolerancePct,
    requiredElements: { ...preset.requiredElements },
    numberingDepth: preset.numberingDepth,
    updatedAt: Date.now(),
  };
}

/** Площадь текстового поля, мм². */
function textArea(format: WorkFormat): number {
  const width = format.paper === 'A4' ? 210 : 148;
  const height = format.paper === 'A4' ? 297 : 210;
  const w = Math.max(40, width - format.marginLeft - format.marginRight);
  const h = Math.max(40, height - format.marginTop - format.marginBottom);
  return w * h;
}

const BASE_AREA = textArea(DEFAULT_WORK_FORMAT);

/** Авто-оценка числа слов на страницу по формату (14 pt, 1.5 → ≈250). */
export function estimateWordsPerPage(format: WorkFormat): number {
  const sizeK = (DEFAULT_WORK_FORMAT.fontSize / Math.max(8, format.fontSize)) ** 2;
  const lineK = DEFAULT_WORK_FORMAT.lineSpacing / Math.max(1, format.lineSpacing);
  const areaK = textArea(format) / BASE_AREA;
  const value = DEFAULT_WORDS_PER_PAGE * areaK * sizeK * lineK;
  return Math.max(50, Math.round(value / 5) * 5);
}

/** Итоговое число слов на страницу: ручное значение или авто-расчёт. */
export function effectiveWordsPerPage(format: WorkFormat): number {
  if (format.wordsPerPage && format.wordsPerPage > 0) return format.wordsPerPage;
  return estimateWordsPerPage(format);
}

/** Заголовок главы в том виде, в котором он хранится в разделе: «Глава 1. Название». */
export function workChapterTitle(index: number, title: string): string {
  const clean = title.trim();
  if (/^глава\s+\d+/i.test(clean)) return clean;
  return `Глава ${index + 1}. ${clean}`;
}

/** Заголовок параграфа: «1.1. Название». */
export function workParagraphTitle(
  chapterIndex: number,
  paragraphIndex: number,
  title: string,
): string {
  const clean = title.trim();
  const code = `${chapterIndex + 1}.${paragraphIndex + 1}`;
  if (new RegExp(`^${code.replace('.', '\\.')}\\.?\\s`).test(clean)) return clean;
  return `${code}. ${clean}`;
}

export interface WorkSummary {
  kindLabel: string;
  wordsPerPage: number;
  tolerancePct: number;
  targetWords: number | null;
}

export function workSummary(settings: WorkSettings): WorkSummary {
  const wpp = effectiveWordsPerPage(settings.format);
  return {
    kindLabel: WORK_KIND_LABEL[settings.kind],
    wordsPerPage: wpp,
    tolerancePct: settings.tolerancePct,
    targetWords:
      settings.targetWords && settings.targetWords > 0
        ? settings.targetWords
        : settings.targetPages && settings.targetPages > 0
          ? Math.round(settings.targetPages * wpp)
          : null,
  };
}

/** Текст формата для подсказки/сводки: «A4 · Times New Roman 14 pt · 1,5 · поля 30/15/20/20 мм». */
export function formatSummary(format: WorkFormat): string {
  const spacing = String(format.lineSpacing).replace('.', ',');
  return `${format.paper} · ${format.fontFamily} ${format.fontSize} pt · ${spacing} · поля ${format.marginLeft}/${format.marginRight}/${format.marginTop}/${format.marginBottom} мм`;
}
