const DOCX_EXT = ['.docx'];
const TEXT_EXT = ['.txt', '.md', '.markdown'];
const JSON_EXT = ['.json'];

export const IMPORT_ACCEPT = [...DOCX_EXT, ...TEXT_EXT].join(',');
export const JSON_ACCEPT = JSON_EXT.join(',');

export interface ImportedText {
  text: string;
  fileName: string;
  paragraphs: number;
}

/** Читает JSON-файл (например, link_issues.json) и возвращает разобранный объект. */
export async function readJsonFile<T>(file: File): Promise<T> {
  if (!file.name.toLowerCase().endsWith('.json')) {
    throw new Error('Нужен файл .json');
  }
  const raw = await file.text();
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('Не удалось разобрать JSON.');
  }
}

export async function readTextFile(file: File): Promise<ImportedText> {
  const name = file.name.toLowerCase();
  let text: string;

  if (DOCX_EXT.some((ext) => name.endsWith(ext))) {
    const mammoth = await import('mammoth/mammoth.browser');
    const buffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    text = result.value;
  } else if (TEXT_EXT.some((ext) => name.endsWith(ext))) {
    text = await file.text();
  } else {
    throw new Error('Поддерживаются файлы .docx, .txt, .md');
  }

  const normalized = normalizeText(text);
  return {
    text: normalized,
    fileName: file.name,
    paragraphs: normalized.split(/\n{2,}/).filter(Boolean).length,
  };
}

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sectionTitleFromFile(fileName: string): string {
  return fileName.replace(/\.(docx|txt|md|markdown)$/i, '').trim() || 'Импортированный раздел';
}
