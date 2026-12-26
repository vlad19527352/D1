#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Черновая сборка главы 1:
1. Перенумерация ссылок в тексте по разделам (сквозная нумерация).
2. Очистка списка литературы от технического мусора.
3. Сохранение текста и отдельного списка в DOCX.

Запуск из корня репозитория:
    python tools/build_draft.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from docx import Document
from docx.shared import Pt

ROOT = Path(__file__).resolve().parent.parent
CHAPTER_FILE = ROOT / "Глава1.docx"
BIBLIO_FILE = ROOT / "Список использованных источников и литературы для 1 главы.docx"
OUT_DIR = ROOT / "output"

# Смещение локальной нумерации раздела к сквозной нумерации главы.
# Введение: 1–35 -> 1–35 (offset 0)
# 1.1: 1–18 -> 36–53 (offset 35)
# 1.2: 1–26 -> 54–79 (offset 53)
# 1.3: 1–24 -> 80–103 (offset 79)
# 1.4: 1–25 -> 104–128, 36–80 -> 139–183 (offset 103)
# Заключение: 36–80 -> 139–183 (offset 103)
SECTION_OFFSETS = {
    "intro": 0,
    "s1_1": 35,
    "s1_2": 53,
    "s1_3": 79,
    "s1_4": 103,
    "conclusion": 103,
}

SECTION_PATTERNS = [
    ("intro", re.compile(r"^Введение$")),
    ("s1_1", re.compile(r"^1\.1\.\s")),
    ("s1_2", re.compile(r"^1\.2\.\s")),
    ("s1_3", re.compile(r"^1\.3\.\s")),
    ("s1_4", re.compile(r"^1\.4\.\s")),
    ("conclusion", re.compile(r"^ЗАКЛЮЧЕНИЕ$")),
]

CITATION_RE = re.compile(r"\[(\d+)(?:\s*([–-])\s*(\d+))?\]")

MISC_PREFIXES = (
    "Примечание:",
    "⁂",
    "Платформа Cyberleninka",
)


def detect_section(text: str) -> str | None:
    s = text.strip()
    for sid, pattern in SECTION_PATTERNS:
        if pattern.match(s):
            return sid
    return None


def renumber_citation(match: re.Match, offset: int) -> str:
    a = int(match.group(1)) + offset
    if match.group(3):
        b = int(match.group(3)) + offset
        return f"[{a}–{b}]"
    return f"[{a}]"


def renumber_runs(paragraph, offset: int) -> int:
    changed = 0
    for run in paragraph.runs:
        if "[" not in run.text:
            continue
        new_text, n = CITATION_RE.subn(lambda m: renumber_citation(m, offset), run.text)
        if n:
            run.text = new_text
            changed += n
    return changed


def build_renumbered_chapter() -> dict:
    doc = Document(CHAPTER_FILE)
    current = None
    stats: dict[str, int] = {sid: 0 for sid in SECTION_OFFSETS}
    unknown = 0

    for paragraph in doc.paragraphs:
        detected = detect_section(paragraph.text)
        if detected:
            current = detected
            continue
        if current is None:
            continue
        offset = SECTION_OFFSETS[current]
        changed = renumber_runs(paragraph, offset)
        stats[current] += changed
        unknown += changed

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = OUT_DIR / "Глава1_сквозная_нумерация.docx"
    doc.save(out_file)
    return {"file": out_file.name, "stats": stats, "total": unknown}


def clean_bibliography() -> dict:
    """Создаёт отдельный DOCX со списком литературы без мусорных строк."""
    src = Document(BIBLIO_FILE)
    out = Document()

    title = out.add_paragraph()
    run = title.add_run("Список использованных источников и литературы")
    run.bold = True
    run.font.size = Pt(14)

    categories = {
        "Нормативные правовые акты Российской Федерации",
        "Монографии и учебные пособия",
        "Диссертационные исследования",
        "Научные статьи и журнальные публикации",
        "Статистические источники и справочные материалы",
        "Интернет-источники и электронные ресурсы",
    }

    entries = 0
    urls = 0
    skipped = 0
    for p in src.paragraphs:
        text = p.text.strip()
        if not text:
            continue
        if text == "Список использованных источников и литературы для главы 1":
            continue
        if any(text.startswith(prefix) for prefix in MISC_PREFIXES):
            skipped += 1
            continue
        if text in categories:
            h = out.add_paragraph()
            r = h.add_run(text)
            r.bold = True
            continue
        if re.match(r"^https?://", text):
            out.add_paragraph(text)
            urls += 1
            continue
        out.add_paragraph(text)
        entries += 1

    out_file = OUT_DIR / "Список_литературы_глава1.docx"
    out.save(out_file)
    return {"file": out_file.name, "entries": entries, "urls": urls, "skipped": skipped}


def main() -> None:
    if not CHAPTER_FILE.exists():
        print(f"Не найден файл: {CHAPTER_FILE}", file=sys.stderr)
        sys.exit(1)
    if not BIBLIO_FILE.exists():
        print(f"Не найден файл: {BIBLIO_FILE}", file=sys.stderr)
        sys.exit(1)

    chapter_info = build_renumbered_chapter()
    biblio_info = clean_bibliography()

    report = [
        "# Черновая сборка главы 1",
        "",
        "## Перенумерация ссылок",
    ]
    for sid, count in chapter_info["stats"].items():
        report.append(f"- {sid}: заменено ссылок {count}")
    report.append(f"- Всего: {chapter_info['total']}")
    report.append("")
    report.append("## Список литературы")
    report.append(f"- Записей: {biblio_info['entries']}")
    report.append(f"- URL: {biblio_info['urls']}")
    report.append(f"- Пропущено технических строк: {biblio_info['skipped']}")
    report.append("")
    report.append("## Файлы")
    report.append(f"- {chapter_info['file']}")
    report.append(f"- {biblio_info['file']}")

    (OUT_DIR / "renumber_report.md").write_text("\n".join(report), encoding="utf-8")
    print("Готово.")
    print(f"  {OUT_DIR / chapter_info['file']}")
    print(f"  {OUT_DIR / biblio_info['file']}")
    print(f"  {OUT_DIR / 'renumber_report.md'}")


if __name__ == "__main__":
    main()
