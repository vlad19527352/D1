/**
 * Разбор текста главы на заголовки и подразделы:
 * «Глава 1. …», «Введение», «1.1. …», «1.3.1 …», «ЗАКЛЮЧЕНИЕ».
 */

export type HeadingKind = 'chapter' | 'section' | 'standalone';

export interface HeadingBlock {
  /** Текст заголовка (без текста под ним). */
  title: string;
  /** Уровень: 0 — глава, 1 — подраздел, 2 — подпункт. */
  depth: number;
  /** chapter — глава, section — подраздел/подпункт, standalone — введение/заключение (верхний уровень). */
  kind: HeadingKind;
  /** Текст под заголовком (без самого заголовка). */
  text: string;
}

export interface ParsedHeadings {
  /** Текст до первого заголовка (если есть). */
  preamble: string;
  blocks: HeadingBlock[];
}

const CHAPTER_RE = /^Глава\s+\d+(?:\.\d+)*[.\s]\s*\S/i;
const INTRO_OUTRO_RE = /^(Введение|Заключение|ЗАКЛЮЧЕНИЕ|ВВЕДЕНИЕ)$/;
const NUMBERED_RE = /^(\d+(?:\.\d+)+)\.?\s+([А-ЯЁA-Z«"„].*)$/;

const MAX_HEADING_LENGTH = 300;

function matchHeading(line: string): { depth: number; kind: HeadingKind } | null {
  const text = line.trim();
  if (!text || text.length > MAX_HEADING_LENGTH) return null;
  if (CHAPTER_RE.test(text)) return { depth: 0, kind: 'chapter' };
  if (INTRO_OUTRO_RE.test(text)) return { depth: 1, kind: 'standalone' };
  const numbered = text.match(NUMBERED_RE);
  if (numbered) {
    const parts = numbered[1].split('.').filter(Boolean);
    // «1.1.» — уровень 1, «1.3.1» — уровень 2.
    return { depth: Math.max(1, parts.length - 1), kind: 'section' };
  }
  return null;
}

/** Возвращает уровень заголовка или null, если строка не является заголовком. */
export function headingDepth(line: string): number | null {
  return matchHeading(line)?.depth ?? null;
}

/**
 * Делит текст на блоки по заголовкам. Параграфы разделяются переводами строки;
 * заголовок — отдельный абзац.
 */
export function parseHeadings(text: string): ParsedHeadings {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks: HeadingBlock[] = [];
  const preambleLines: string[] = [];
  let current: HeadingBlock | null = null;
  let lastDepth = -1;

  for (const paragraph of paragraphs) {
    const heading = matchHeading(paragraph);
    if (heading) {
      // Не даём уровню прыгать больше чем на один шаг вниз.
      const normalized = lastDepth < 0 ? heading.depth : Math.min(heading.depth, lastDepth + 1);
      current = {
        title: paragraph,
        depth: normalized,
        kind: heading.kind === 'standalone' ? 'standalone' : heading.kind,
        text: '',
      };
      blocks.push(current);
      lastDepth = normalized;
      continue;
    }
    if (current) {
      current.text = current.text ? `${current.text}\n\n${paragraph}` : paragraph;
    } else {
      preambleLines.push(paragraph);
    }
  }

  return { preamble: preambleLines.join('\n\n'), blocks };
}

/** Есть ли в тексте хотя бы два заголовка и хотя бы один подраздел. */
export function canSplitByHeadings(text: string): boolean {
  const { blocks } = parseHeadings(text);
  if (blocks.length < 2) return false;
  return blocks.some((block) => block.kind === 'section' && block.depth >= 1);
}
