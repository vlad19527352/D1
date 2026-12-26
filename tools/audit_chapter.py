#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Аудит главы 1 и списка литературы.

Скрипт читает DOCX напрямую через XML (zipfile), чтобы сохранить порядок
параграфов и таблиц, извлекает ссылки [n] и записи списка с маркерами,
после чего сохраняет структурированный JSON и текстовый отчёт.

Запуск из корня репозитория:
    python tools/audit_chapter.py
"""

from __future__ import annotations

import json
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHAPTER_FILE = ROOT / "Глава1.docx"
BIBLIO_FILE = ROOT / "Список использованных источников и литературы для 1 главы.docx"
OUT_DIR = ROOT / "data"

# Границы разделов определяются по заголовкам в тексте.
SECTION_TITLES = [
    ("intro", "Введение", r"^Введение$"),
    ("s1_1", "1.1", r"^1\.1\.?\s"),
    ("s1_2", "1.2", r"^1\.2\.?\s"),
    ("s1_3", "1.3", r"^1\.3\.?\s"),
    ("s1_4", "1.4", r"^1\.4\.?\s"),
    ("conclusion", "Заключение", r"^ЗАКЛЮЧЕНИЕ$"),
]

CITATION_RE = re.compile(r"\[(\d+(?:\s*[,;–—-]\s*\d+)*)\]")
CATEGORY_HINTS = (
    "Нормативные правовые акты",
    "Монографии и учебные пособия",
    "Диссертационные исследования",
    "Научные статьи и журнальные публикации",
    "Статистические источники и справочные материалы",
    "Интернет-источники и электронные ресурсы",
)


def extract_paragraphs(docx_path: Path) -> list[dict]:
    """Извлекает параграфы из word/document.xml в порядке документа."""
    with zipfile.ZipFile(docx_path) as z:
        xml = z.read("word/document.xml").decode("utf-8")

    paragraphs: list[dict] = []
    # Параграфы внутри таблиц тоже попадают сюда; для аудита это нормально.
    for m in re.finditer(r"<w:p[ >].*?</w:p>", xml, re.S):
        block = m.group(0)
        texts = re.findall(r"<w:t[^>]*>(.*?)</w:t>", block, re.S)
        text = "".join(texts)
        text = (
            text.replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", '"')
            .replace("&apos;", "'")
        )
        paragraphs.append({"index": len(paragraphs), "text": text})
    return paragraphs


def split_sections(paragraphs: list[dict]) -> list[dict]:
    """Разбивает параграфы на разделы по заголовкам."""
    starts: list[tuple[int, str, str]] = []
    for p in paragraphs:
        text = p["text"].strip()
        for sid, title, pattern in SECTION_TITLES:
            if re.match(pattern, text, re.I):
                starts.append((p["index"], sid, title))
                break

    if not starts:
        raise RuntimeError("Не найдены заголовки разделов")

    sections: list[dict] = []
    for i, (start, sid, title) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(paragraphs)
        sections.append(
            {
                "id": sid,
                "title": title,
                "start": start,
                "end": end,
                "paragraphs": paragraphs[start:end],
            }
        )
    return sections


def parse_citation_group(raw: str) -> list[int]:
    """Разворачивает группу ссылок вида '1, 2, 5–7' в список номеров."""
    numbers: list[int] = []
    for part in re.split(r"[,;]", raw):
        part = part.strip()
        rng = re.match(r"^(\d+)\s*[–—-]\s*(\d+)$", part)
        if rng:
            a, b = int(rng.group(1)), int(rng.group(2))
            if a <= b:
                numbers.extend(range(a, b + 1))
        elif part.isdigit():
            numbers.append(int(part))
    return numbers


def extract_citations(section: dict) -> list[dict]:
    """Извлекает ссылки из параграфов раздела с контекстом."""
    result: list[dict] = []
    for p in section["paragraphs"]:
        text = p["text"]
        for m in CITATION_RE.finditer(text):
            numbers = parse_citation_group(m.group(1))
            start = max(0, m.start() - 120)
            end = min(len(text), m.end() + 120)
            result.append(
                {
                    "paragraph": p["index"],
                    "raw": m.group(0),
                    "numbers": numbers,
                    "context": text[start:end].replace("\n", " "),
                }
            )
    return result


def parse_bibliography(paragraphs: list[dict]) -> dict:
    """Разбирает список литературы: категории, записи, маркеры, URL."""
    entries: list[dict] = []
    urls: list[str] = []
    category = ""

    for p in paragraphs:
        text = p["text"].strip()
        if not text:
            continue

        if text in CATEGORY_HINTS:
            category = text
            continue

        if re.match(r"^https?://", text):
            urls.append(text)
            continue

        # Маркеры: [1], [^83], [1][2] и т.п.
        markers = [
            {"raw": m.group(0), "number": int(m.group(2)), "caret": m.group(1) == "^"}
            for m in re.finditer(r"\[(\^?)(\d+)\]", text)
        ]
        clean = re.sub(r"\[(\^?)(\d+)\]", "", text).strip()
        entries.append(
            {
                "index": p["index"],
                "category": category,
                "text": clean,
                "raw": text,
                "markers": markers,
            }
        )

    return {"entries": entries, "urls": urls}


def build_report(chapter_sections: list[dict], bibliography: dict) -> str:
    lines: list[str] = []
    lines.append("# Аудит главы 1")
    lines.append("")
    lines.append("## Разделы и ссылки")
    total_citations = 0
    for section in chapter_sections:
        citations = section["citations"]
        unique = sorted({n for c in citations for n in c["numbers"]})
        total_citations += len(citations)
        lines.append(
            f"- **{section['title']}** (параграфы {section['start']}–{section['end']}): "
            f"ссылок {len(citations)}, уникальных номеров {len(unique)}, "
            f"диапазон {unique[0] if unique else '—'}–{unique[-1] if unique else '—'}"
        )
    lines.append("")
    lines.append(f"Всего ссылок в тексте: {total_citations}")
    lines.append("")

    entries = bibliography["entries"]
    lines.append("## Список литературы")
    lines.append(f"- Записей: {len(entries)}")
    lines.append(f"- URL: {len(bibliography['urls'])}")

    with_markers = [e for e in entries if e["markers"]]
    without_markers = [e for e in entries if not e["markers"]]
    lines.append(f"- Записей с маркерами: {len(with_markers)}")
    lines.append(f"- Записей без маркеров: {len(without_markers)}")
    lines.append("")

    num_to_entries: dict[int, list[dict]] = defaultdict(list)
    for e in entries:
        for m in e["markers"]:
            num_to_entries[m["number"]].append(e)

    conflicts = {n: es for n, es in num_to_entries.items() if len(es) > 1}
    lines.append("## Конфликты номеров")
    if conflicts:
        for n in sorted(conflicts):
            lines.append(f"- **[{n}]**:")
            for e in conflicts[n]:
                lines.append(f"  - {e['text'][:120]}")
    else:
        lines.append("- нет")
    lines.append("")

    lines.append("## Записи без маркеров")
    for e in without_markers:
        lines.append(f"- {e['text'][:160]}")
    lines.append("")

    lines.append("## Записи с несколькими маркерами")
    for e in entries:
        if len(e["markers"]) > 1:
            nums = ", ".join(str(m["number"]) for m in e["markers"])
            lines.append(f"- [{nums}] {e['text'][:160]}")
    lines.append("")

    return "\n".join(lines)


def main() -> None:
    if not CHAPTER_FILE.exists():
        print(f"Не найден файл: {CHAPTER_FILE}", file=sys.stderr)
        sys.exit(1)
    if not BIBLIO_FILE.exists():
        print(f"Не найден файл: {BIBLIO_FILE}", file=sys.stderr)
        sys.exit(1)

    chapter_paragraphs = extract_paragraphs(CHAPTER_FILE)
    sections = split_sections(chapter_paragraphs)
    for section in sections:
        section["citations"] = extract_citations(section)

    biblio_paragraphs = extract_paragraphs(BIBLIO_FILE)
    bibliography = parse_bibliography(biblio_paragraphs)

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    chapter_data = {
        "file": CHAPTER_FILE.name,
        "paragraphs": chapter_paragraphs,
        "sections": [
            {
                "id": s["id"],
                "title": s["title"],
                "start": s["start"],
                "end": s["end"],
                "citations": s["citations"],
            }
            for s in sections
        ],
    }
    (OUT_DIR / "chapter1_audit.json").write_text(
        json.dumps(chapter_data, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT_DIR / "bibliography1_audit.json").write_text(
        json.dumps(bibliography, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT_DIR / "audit_report.md").write_text(
        build_report(sections, bibliography), encoding="utf-8"
    )

    print("Готово.")
    print(f"  {OUT_DIR / 'chapter1_audit.json'}")
    print(f"  {OUT_DIR / 'bibliography1_audit.json'}")
    print(f"  {OUT_DIR / 'audit_report.md'}")


if __name__ == "__main__":
    main()
