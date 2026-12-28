#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Черновая сборка главы 1:
1. Перенумерация ссылок в тексте по разделам (сквозная нумерация).
2. Удаление из текста главы блоков URL (примечаний) — все источники должны
   находиться только в отдельном списке литературы.
3. Добавление в список литературы URL, которые есть в главе, но отсутствуют
   в списке.
4. Сохранение итоговых файлов:
   - output/Глава1_текст.docx — текст главы с подразделами;
   - output/Список_литературы_глава1.docx — список литературы.
   Промежуточные файлы складываются в output/_промежуточные/.

Запуск из корня репозитория:
    python tools/build_draft.py
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

from docx import Document
from docx.shared import Pt

ROOT = Path(__file__).resolve().parent.parent
CHAPTER_FILE = ROOT / "Глава1.docx"
BIBLIO_FILE = ROOT / "Список использованных источников и литературы для 1 главы.docx"
OUT_DIR = ROOT / "output"
TMP_DIR = OUT_DIR / "_промежуточные"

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
URL_RE = re.compile(r"^https?://\S+$", re.IGNORECASE)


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


def is_url_paragraph(paragraph) -> bool:
    return bool(URL_RE.match(paragraph.text.strip()))


def remove_url_blocks(doc) -> list[str]:
    """Удаляет из главы абзацы-URL и пустые абзацы вокруг них.

    Возвращает список удалённых URL в порядке появления.
    """
    paragraphs = list(doc.paragraphs)
    removed_urls: list[str] = []
    to_remove: set[int] = set()

    i = 0
    while i < len(paragraphs):
        if not is_url_paragraph(paragraphs[i]):
            i += 1
            continue

        # Начало блока URL.
        start = i
        while i < len(paragraphs) and is_url_paragraph(paragraphs[i]):
            removed_urls.append(paragraphs[i].text.strip())
            to_remove.add(i)
            i += 1
        end = i - 1

        # Пустые абзацы перед блоком URL (в конце текста раздела).
        j = start - 1
        while j >= 0 and not paragraphs[j].text.strip():
            to_remove.add(j)
            j -= 1

        # Пустые абзацы после блока URL (до следующего заголовка/текста).
        j = end + 1
        while j < len(paragraphs) and not paragraphs[j].text.strip():
            to_remove.add(j)
            j += 1

    for index in sorted(to_remove, reverse=True):
        p = paragraphs[index]
        p._element.getparent().remove(p._element)

    return removed_urls


def build_renumbered_chapter() -> dict:
    doc = Document(CHAPTER_FILE)
    current = None
    stats: dict[str, int] = {sid: 0 for sid in SECTION_OFFSETS}
    total = 0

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
        total += changed

    removed_urls = remove_url_blocks(doc)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = OUT_DIR / "Глава1_текст.docx"
    doc.save(out_file)
    return {
        "file": out_file.name,
        "stats": stats,
        "total": total,
        "removed_urls": removed_urls,
        "paragraphs_left": len(doc.paragraphs),
    }


def unique_in_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result


def clean_bibliography(chapter_urls: list[str]) -> dict:
    """Создаёт отдельный DOCX со списком литературы и добавляет недостающие URL."""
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
    seen_urls: set[str] = set()
    existing_urls: list[str] = []

    for p in src.paragraphs:
        text = p.text.strip()
        if not text:
            continue
        if text == "Список использованных источников и литературы для главы 1":
            continue
        if text.startswith(("Примечание:", "⁂", "Платформа Cyberleninka")):
            skipped += 1
            continue
        if text in categories:
            h = out.add_paragraph()
            r = h.add_run(text)
            r.bold = True
            continue
        if URL_RE.match(text):
            out.add_paragraph(text)
            urls += 1
            seen_urls.add(text)
            existing_urls.append(text)
            continue
        out.add_paragraph(text)
        entries += 1

    # URL, которые есть в тексте главы, но отсутствуют в списке литературы.
    missing = [u for u in unique_in_order(chapter_urls) if u not in seen_urls]
    for url in missing:
        out.add_paragraph(url)

    out_file = OUT_DIR / "Список_литературы_глава1.docx"
    out.save(out_file)
    return {
        "file": out_file.name,
        "entries": entries,
        "urls": urls,
        "added_urls": len(missing),
        "skipped": skipped,
    }


def main() -> None:
    if not CHAPTER_FILE.exists():
        print(f"Не найден файл: {CHAPTER_FILE}", file=sys.stderr)
        sys.exit(1)
    if not BIBLIO_FILE.exists():
        print(f"Не найден файл: {BIBLIO_FILE}", file=sys.stderr)
        sys.exit(1)

    TMP_DIR.mkdir(parents=True, exist_ok=True)

    chapter_info = build_renumbered_chapter()
    biblio_info = clean_bibliography(chapter_info["removed_urls"])

    report = [
        "# Черновая сборка главы 1",
        "",
        "## Перенумерация ссылок",
    ]
    for sid, count in chapter_info["stats"].items():
        report.append(f"- {sid}: заменено ссылок {count}")
    report.append(f"- Всего: {chapter_info['total']}")
    report.append("")
    report.append("## Очистка текста от URL")
    report.append(f"- Удалено абзацев-URL: {len(chapter_info['removed_urls'])}")
    report.append(f"- Уникальных URL: {len(unique_in_order(chapter_info['removed_urls']))}")
    report.append("")
    report.append("## Список литературы")
    report.append(f"- Записей: {biblio_info['entries']}")
    report.append(f"- URL в списке: {biblio_info['urls']}")
    report.append(f"- Добавлено URL из главы: {biblio_info['added_urls']}")
    report.append(f"- Пропущено технических строк: {biblio_info['skipped']}")
    report.append("")
    report.append("## Файлы")
    report.append(f"- {chapter_info['file']}")
    report.append(f"- {biblio_info['file']}")

    (TMP_DIR / "renumber_report.md").write_text("\n".join(report), encoding="utf-8")
    print("Готово.")
    print(f"  {OUT_DIR / chapter_info['file']}")
    print(f"  {OUT_DIR / biblio_info['file']}")
    print(f"  {TMP_DIR / 'renumber_report.md'}")


if __name__ == "__main__":
    main()
