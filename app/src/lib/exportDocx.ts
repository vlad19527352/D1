/**
 * Экспорт текста раздела в .docx без внешних зависимостей.
 *
 * Документ собирается как минимальный OOXML-пакет (ZIP без сжатия):
 * [Content_Types].xml, _rels/.rels, word/document.xml.
 * Оформление: Times New Roman 14 pt, абзацы по ширине, заголовок жирным по центру.
 */

const encoder = new TextEncoder();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Простейший ZIP-архив (метод store) из набора файлов. */
function buildZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // имена в UTF-8
    lv.setUint16(8, 0, true); // метод: store
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, file.data.length, true);
    lv.setUint32(22, file.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);

    parts.push(local, file.data);

    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, file.data.length, true);
    cv.setUint32(24, file.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    central.push(cd);

    offset += local.length + file.data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/** Формат экспорта .docx: берётся из параметров работы (если переданы). */
export interface DocxOptions {
  paper?: 'A4' | 'A5';
  fontFamily?: string;
  fontSize?: number;
  lineSpacing?: number;
  marginLeft?: number;
  marginRight?: number;
  marginTop?: number;
  marginBottom?: number;
  align?: 'both' | 'left';
  firstLineIndent?: number;
  pageNumbers?: boolean;
}

/** Размеры листа в twips (портрет). */
const PAPER_SIZES: Record<'A4' | 'A5', { w: number; h: number }> = {
  A4: { w: 11906, h: 16838 },
  A5: { w: 8391, h: 11906 },
};

/** Миллиметры → twips (1/20 пункта). */
function mmToTwips(mm: number): number {
  return Math.round((mm / 25.4) * 1440);
}

/** Сантиметры → twips. */
function cmToTwips(cm: number): number {
  return Math.round((cm / 2.54) * 1440);
}

function paragraphXml(
  text: string,
  format: Required<DocxOptions>,
  options: { bold?: boolean; center?: boolean; noIndent?: boolean } = {},
): string {
  // Порядок дочерних элементов w:pPr по схеме OOXML: spacing → ind → jc.
  const props: string[] = [];
  const line = Math.round(240 * Math.max(1, format.lineSpacing));
  props.push(`<w:spacing w:line="${line}" w:lineRule="auto" w:after="120"/>`);
  if (!options.center && !options.noIndent && format.firstLineIndent > 0) {
    props.push(`<w:ind w:firstLine="${cmToTwips(format.firstLineIndent)}"/>`);
  }
  if (options.center) props.push('<w:jc w:val="center"/>');
  else props.push(`<w:jc w:val="${format.align === 'left' ? 'left' : 'both'}"/>`);

  // Порядок дочерних элементов w:rPr по схеме OOXML: rFonts → b → sz → szCs.
  const half = Math.round(format.fontSize * 2);
  const font = escapeXml(format.fontFamily);
  const runProps = [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`,
    options.bold ? '<w:b/>' : '',
    `<w:sz w:val="${half}"/>`,
    `<w:szCs w:val="${half}"/>`,
  ].join('');

  return (
    `<w:p><w:pPr>${props.join('')}</w:pPr>` +
    `<w:r><w:rPr>${runProps}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
  );
}

// ---------------------------------------------------------------------------
// Таблицы markdown → w:tbl
// ---------------------------------------------------------------------------

type CellAlign = 'left' | 'center' | 'right';

interface TablePiece {
  kind: 'table';
  rows: string[][];
  aligns: (CellAlign | null)[];
}
interface TextPiece {
  kind: 'text';
  text: string;
}

/** Строка похожа на строку таблицы: содержит вертикальную черту. */
function looksLikeTableRow(line: string): boolean {
  return line.includes('|');
}

function splitTableRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  return value.split('|').map((cell) => cell.trim());
}

/** Строка-разделитель markdown-таблицы: «| --- | :---: | ---: |». */
function parseSeparatorRow(line: string): (CellAlign | null)[] | null {
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const aligns: (CellAlign | null)[] = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell.replace(/\s+/g, ''))) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : null);
  }
  return aligns;
}

/** Делит текст на обычные фрагменты и markdown-таблицы. */
function splitTableBlocks(text: string): (TablePiece | TextPiece)[] {
  const lines = text.split('\n');
  const out: (TablePiece | TextPiece)[] = [];
  let buffer: string[] = [];
  const flush = () => {
    if (buffer.length > 0) {
      out.push({ kind: 'text', text: buffer.join('\n') });
      buffer = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const next = i + 1 < lines.length ? lines[i + 1] : '';
    const aligns = looksLikeTableRow(line) && looksLikeTableRow(next)
      ? parseSeparatorRow(next)
      : null;
    if (!aligns) {
      buffer.push(line);
      i += 1;
      continue;
    }

    flush();
    const header = splitTableRow(line);
    const width = Math.max(1, header.length);
    const rows: string[][] = [header];
    i += 2;
    while (i < lines.length && looksLikeTableRow(lines[i])) {
      const cells = splitTableRow(lines[i]);
      const row = cells.slice(0, width);
      while (row.length < width) row.push('');
      rows.push(row);
      i += 1;
    }
    for (const row of rows) {
      while (row.length < width) row.push('');
    }
    const columnAligns: (CellAlign | null)[] = [];
    for (let c = 0; c < width; c += 1) columnAligns.push(aligns[c] ?? null);
    out.push({ kind: 'table', rows, aligns: columnAligns });
  }
  flush();
  return out;
}

/** Абзац внутри ячейки таблицы: без красной строки, одинарный интервал. */
function cellParagraphXml(
  text: string,
  format: Required<DocxOptions>,
  options: { bold?: boolean; align?: CellAlign } = {},
): string {
  const half = Math.round(format.fontSize * 2);
  const font = escapeXml(format.fontFamily);
  const runProps =
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>` +
    (options.bold ? '<w:b/>' : '') +
    `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;
  const jc = options.align ?? 'left';
  const value = escapeXml(text).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
  return (
    '<w:p><w:pPr>' +
    '<w:spacing w:line="240" w:lineRule="auto" w:before="20" w:after="20"/>' +
    `<w:jc w:val="${jc}"/>` +
    '</w:pPr>' +
    `<w:r><w:rPr>${runProps}</w:rPr><w:t xml:space="preserve">${value}</w:t></w:r></w:p>`
  );
}

/** Таблица Word: рамки, шапка жирным, ширины поровну на всю ширину текста. */
function tableXml(
  rows: string[][],
  aligns: (CellAlign | null)[],
  format: Required<DocxOptions>,
): string {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const textWidth =
    PAPER_SIZES[format.paper].w -
    mmToTwips(format.marginLeft) -
    mmToTwips(format.marginRight);
  const colWidth = Math.max(400, Math.floor(textWidth / columns));

  const grid = `<w:tblGrid>${Array.from({ length: columns }, () =>
    `<w:gridCol w:w="${colWidth}"/>`,
  ).join('')}</w:tblGrid>`;

  const border = (name: string) =>
    `<w:${name} w:val="single" w:sz="6" w:space="0" w:color="auto"/>`;
  const borders =
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') +
    '</w:tblBorders>';

  const body = rows
    .map((row, rowIndex) => {
      const isHeader = rowIndex === 0;
      const cells = Array.from({ length: columns }, (_, colIndex) => {
        const value = (row[colIndex] ?? '').trim();
        return (
          '<w:tc><w:tcPr>' +
          `<w:tcW w:w="${colWidth}" w:type="dxa"/>` +
          (isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="EDF2F7"/>' : '') +
          '</w:tcPr>' +
          cellParagraphXml(value, format, {
            bold: isHeader,
            align: isHeader ? 'center' : aligns[colIndex] ?? 'left',
          }) +
          '</w:tc>'
        );
      }).join('');
      const trPr = isHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join('');

  return (
    '<w:tbl><w:tblPr>' +
    `<w:tblW w:w="${colWidth * columns}" w:type="dxa"/>` +
    borders +
    '<w:tblCellMar>' +
    '<w:top w:w="60" w:type="dxa"/><w:left w:w="90" w:type="dxa"/>' +
    '<w:bottom w:w="60" w:type="dxa"/><w:right w:w="90" w:type="dxa"/>' +
    '</w:tblCellMar>' +
    '</w:tblPr>' +
    grid +
    body +
    '</w:tbl>'
  );
}

function buildDocumentXml(
  blocks: DocxBlock[],
  format: Required<DocxOptions>,
): string {
  const paragraphs: string[] = [];
  for (const block of blocks) {
    const text = block.text.trim();
    if (!text) continue;
    if (block.style === 'title') {
      paragraphs.push(paragraphXml(text, format, { bold: true, center: true }));
    } else if (block.style === 'heading') {
      paragraphs.push(paragraphXml(text, format, { bold: true, center: true, noIndent: true }));
    } else {
      for (const piece of splitTableBlocks(text.replace(/\r\n?/g, '\n'))) {
        if (piece.kind === 'table') {
          paragraphs.push(tableXml(piece.rows, piece.aligns, format));
          continue;
        }
        for (const part of piece.text.split(/\n+/)) {
          const value = part.trim();
          if (value) paragraphs.push(paragraphXml(value, format));
        }
      }
    }
  }

  const footerRef = format.pageNumbers
    ? '<w:footerReference w:type="default" r:id="rIdFooter1"/>'
    : '';
  const relsNs = format.pageNumbers
    ? ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    : '';

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document${relsNs} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    '<w:body>' +
    paragraphs.join('') +
    '<w:sectPr>' +
    footerRef +
    `<w:pgSz w:w="${PAPER_SIZES[format.paper].w}" w:h="${PAPER_SIZES[format.paper].h}"/>` +
    `<w:pgMar w:top="${mmToTwips(format.marginTop)}" w:right="${mmToTwips(format.marginRight)}" ` +
    `w:bottom="${mmToTwips(format.marginBottom)}" w:left="${mmToTwips(format.marginLeft)}" ` +
    'w:header="708" w:footer="708" w:gutter="0"/>' +
    '</w:sectPr>' +
    '</w:body></w:document>'
  );
}

/** Нижний колонтитул с номером страницы (поле PAGE). */
function buildFooterXml(format: Required<DocxOptions>): string {
  const half = Math.round(format.fontSize * 2);
  const font = escapeXml(format.fontFamily);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
    '<w:r><w:rPr>' +
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>` +
    `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>` +
    '</w:rPr><w:fldChar w:fldCharType="begin"/></w:r>' +
    '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    '<w:r><w:t>1</w:t></w:r>' +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
    '</w:p></w:ftr>'
  );
}

const DEFAULT_DOCX_OPTIONS: Required<DocxOptions> = {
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
  pageNumbers: false,
};

function resolveDocxOptions(options?: DocxOptions): Required<DocxOptions> {
  const merged = { ...DEFAULT_DOCX_OPTIONS, ...(options ?? {}) };
  return {
    ...merged,
    fontFamily: merged.fontFamily.trim() || DEFAULT_DOCX_OPTIONS.fontFamily,
    fontSize: Math.min(36, Math.max(8, merged.fontSize)),
    lineSpacing: Math.min(3, Math.max(1, merged.lineSpacing)),
    paper: merged.paper === 'A5' ? 'A5' : 'A4',
  };
}

/** Блок документа: заголовок, подзаголовок раздела или обычный текст. */
export interface DocxBlock {
  text: string;
  style?: 'title' | 'heading' | 'paragraph';
}

/** Собирает .docx из набора блоков и запускает скачивание в браузере. */
export function exportDocxBlocks(
  fileName: string,
  blocks: DocxBlock[],
  options?: DocxOptions,
): void {
  const format = resolveDocxOptions(options);
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    (format.pageNumbers
      ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
      : '') +
    '</Types>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const files = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rels) },
    {
      name: 'word/document.xml',
      data: encoder.encode(buildDocumentXml(blocks, format)),
    },
  ];

  if (format.pageNumbers) {
    files.push({
      name: 'word/_rels/document.xml.rels',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
          '</Relationships>',
      ),
    });
    files.push({
      name: 'word/footer1.xml',
      data: encoder.encode(buildFooterXml(format)),
    });
  }

  const zip = buildZip(files);

  const blob = new Blob([zip.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Отзываем ссылку не сразу: часть браузеров обрывает скачивание при мгновенном отзыве.
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Собирает .docx из заголовка и одного текста (простой случай — один раздел). */
export function exportDocx(
  fileName: string,
  title: string,
  text: string,
  options?: DocxOptions,
): void {
  const blocks: DocxBlock[] = [];
  if (title.trim()) blocks.push({ text: title, style: 'title' });
  if (text.trim()) blocks.push({ text, style: 'paragraph' });
  exportDocxBlocks(fileName, blocks, options);
}

/** Безопасное имя файла из названия раздела и номера версии. */
export function docxFileName(sectionTitle: string, version: number): string {
  const base = (sectionTitle || 'раздел')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base || 'раздел'}_v${version}.docx`;
}
