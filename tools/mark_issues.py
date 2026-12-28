#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Пометка проблем соответствия ссылок и источников.

Что делает:
1. Строит карту «ссылка -> источник» по двум каналам:
   - введение и заключение: по номеру [n] (простые ссылки);
   - разделы 1.1–1.4: по URL (поля HYPERLINK на закладки fnN).
2. Выявляет:
   - ссылки без источника (номер/URL не найден в списке);
   - неоднозначные ссылки (номер/URL соответствует нескольким записям);
   - источники, на которые нет ссылок в тексте.
3. Сохраняет data/link_issues.json и data/link_issues.md.
4. Делает помеченные копии DOCX:
   - output/Глава1_пометки.docx: ссылки без источника — красным,
     неоднозначные — оранжевым;
   - output/Список_литературы_пометки.docx: источники без ссылок —
     жёлтым фоном, конфликтные записи — голубым фоном.

Запуск из корня репозитория:
    python tools/mark_issues.py
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from copy import deepcopy
from pathlib import Path

from docx import Document
from docx.enum.text import WD_COLOR_INDEX
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import RGBColor
from docx.text.paragraph import Paragraph
from docx.text.run import Run

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
# Промежуточные файлы с пометками не должны лежать рядом с итоговыми.
OUT_DIR = ROOT / "output" / "_промежуточные"

CHAPTER_FILE = ROOT / "Глава1.docx"
BIBLIO_FILE = ROOT / "Список использованных источников и литературы для 1 главы.docx"

CITATION_RE = re.compile(r"\[(\d+)\]")

RED = RGBColor(0xFF, 0x00, 0x00)
ORANGE = RGBColor(0xFF, 0xA5, 0x00)

LEGEND = (
    "Легенда: красный — ссылка без источника; "
    "оранжевый — неоднозначная ссылка (несколько источников); "
    "жёлтый фон — источник без ссылок в тексте; "
    "голубой фон — запись с конфликтным номером."
)


def load_json(name: str):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def build_bib_maps(biblio: dict):
    by_number: dict[int, list[dict]] = defaultdict(list)
    by_url: dict[str, list[dict]] = defaultdict(list)
    for e in biblio["entries"]:
        for m in e["markers"]:
            shown = m.get("shown", "")
            num = re.sub(r"[^\d]", "", shown)
            if num:
                by_number[int(num)].append(e)
            url = m.get("url") or ""
            if url:
                by_url[url].append(e)
    return by_number, by_url


def entry_brief(e: dict) -> dict:
    return {
        "index": e["index"],
        "text": e["text"],
        "category": e["category"],
        "markers": [m.get("shown", "") for m in e["markers"]],
        "urls": [m.get("url", "") for m in e["markers"] if m.get("url")],
        "has_markers": bool(e["markers"]),
    }


def collect_links(chapter: dict, audit: dict):
    """Возвращает плоский список ссылок с метаданными."""
    links: list[dict] = []

    # Введение и заключение — простые ссылки [n] из аудита.
    for sec in audit["sections"]:
        if sec["id"] not in ("intro", "conclusion"):
            continue
        for c in sec.get("citations", []):
            for n in c.get("numbers", []):
                links.append(
                    {
                        "section": sec["id"],
                        "paragraph": c["paragraph"],
                        "shown": f"[{n}]",
                        "number": n,
                        "target": "",
                        "url": "",
                        "context": c.get("context", ""),
                        "kind": "number",
                    }
                )

    # Разделы 1.1–1.4 — поля HYPERLINK на закладки fnN.
    for sec in chapter["sections"]:
        if sec["id"] in ("intro", "conclusion"):
            continue
        for l in sec["links"]:
            links.append(
                {
                    "section": sec["id"],
                    "paragraph": l["paragraph"],
                    "shown": l["shown"],
                    "number": None,
                    "target": l.get("target", ""),
                    "url": l.get("url", ""),
                    "context": "",
                    "kind": "url",
                }
            )
    return links


def diagnose(chapter: dict, audit: dict, biblio: dict):
    by_number, by_url = build_bib_maps(biblio)
    links = collect_links(chapter, audit)

    paragraphs = {p["index"]: p["text"] for p in audit["paragraphs"]}

    broken: list[dict] = []
    ambiguous: list[dict] = []
    used_indexes: set[int] = set()

    for l in links:
        if l["kind"] == "number":
            found = by_number.get(l["number"], [])
            reason_key = f"номер [{l['number']}]"
        else:
            url = l["url"]
            found = by_url.get(url, []) if url else []
            reason_key = f"URL {url}" if url else "URL не указан"

        if found:
            for e in found:
                used_indexes.add(e["index"])

        item = {
            "section": l["section"],
            "paragraph": l["paragraph"],
            "shown": l["shown"],
            "number": l["number"],
            "target": l["target"],
            "url": l["url"],
            "context": (paragraphs.get(l["paragraph"], "") or l["context"])[:400],
            "found": [entry_brief(e) for e in found],
        }

        if not found:
            item["reason"] = f"в списке нет записи с {reason_key}"
            broken.append(item)
        elif len(found) > 1:
            item["reason"] = f"{reason_key} соответствует {len(found)} записям списка"
            ambiguous.append(item)

    # Все записи списка, не попавшие в используемые.
    used_entries = []
    unused_entries = []
    for e in biblio["entries"]:
        brief = entry_brief(e)
        if e["index"] in used_indexes:
            used_entries.append(brief)
        else:
            brief["reason"] = (
                "запись без номера (маркера) и без ссылок в тексте"
                if not e["markers"]
                else "на запись нет ссылок в тексте"
            )
            unused_entries.append(brief)

    # Сводка по номерам и URL.
    used_numbers = {l["number"] for l in links if l["kind"] == "number"}
    used_urls = {l["url"] for l in links if l["kind"] == "url" and l["url"]}
    broken_numbers = sorted(n for n in used_numbers if not by_number.get(n))
    ambiguous_numbers = sorted(n for n in used_numbers if len(by_number.get(n, [])) > 1)
    broken_urls = sorted(u for u in used_urls if not by_url.get(u))
    ambiguous_urls = sorted(u for u in used_urls if len(by_url.get(u, [])) > 1)

    summary = {
        "links_total": len(links),
        "links_ok": len(links) - len(broken) - len(ambiguous),
        "links_broken": len(broken),
        "links_ambiguous": len(ambiguous),
        "sources_total": len(biblio["entries"]),
        "sources_used": len(used_entries),
        "sources_unused": len(unused_entries),
        "sources_without_markers": sum(1 for e in biblio["entries"] if not e["markers"]),
        "broken_numbers": broken_numbers,
        "ambiguous_numbers": ambiguous_numbers,
        "broken_urls": broken_urls,
        "ambiguous_urls": ambiguous_urls,
    }

    return {
        "summary": summary,
        "broken_links": broken,
        "ambiguous_links": ambiguous,
        "unused_sources": unused_entries,
        "used_sources": used_entries,
        "links": links,
    }


def set_run_color(run: Run, color: RGBColor) -> None:
    run.font.color.rgb = color


def colorize_citations_in_paragraph(paragraph, color_by_number: dict[int, RGBColor]) -> int:
    """
    Красит в параграфе только ссылки [n], для которых задан цвет.
    Если run содержит несколько ссылок, он разбивается на части.
    Возвращает число покрашенных ссылок.
    """
    if not color_by_number:
        return 0
    changed = 0
    for run in list(paragraph.runs):
        text = run.text
        if "[" not in text:
            continue
        parts = CITATION_RE.split(text)
        # split с группой: [до, n, между, n, ...]
        if len(parts) == 1:
            continue
        has_target = False
        for i in range(1, len(parts), 2):
            if parts[i].isdigit() and int(parts[i]) in color_by_number:
                has_target = True
                break
        if not has_target:
            continue

        # Собираем новые run'ы: текст и ссылки.
        new_runs = []
        i = 0
        while i < len(parts):
            if i % 2 == 0:
                chunk = parts[i]
                if chunk:
                    new_runs.append((chunk, None))
            else:
                num = int(parts[i])
                chunk = f"[{num}]"
                color = color_by_number.get(num)
                if color is not None:
                    changed += 1
                new_runs.append((chunk, color))
            i += 1

        if not new_runs:
            continue

        base_r = run._r
        prev = base_r
        for chunk, color in new_runs:
            new_r = deepcopy(base_r)
            # Удаляем старые w:t
            for t in new_r.findall(qn("w:t")):
                new_r.remove(t)
            t = OxmlElement("w:t")
            t.text = chunk
            t.set(qn("xml:space"), "preserve")
            new_r.append(t)
            prev.addnext(new_r)
            prev = new_r
            if color is not None:
                new_run = Run(new_r, paragraph)
                set_run_color(new_run, color)
        base_r.getparent().remove(base_r)
    return changed


def all_paragraphs(doc: Document) -> list[Paragraph]:
    """Все параграфы документа в порядке XML, включая параграфы таблиц."""
    return [Paragraph(p, doc) for p in doc.element.body.iter(qn("w:p"))]


def mark_chapter(issues: dict, out_file: Path) -> dict:
    doc = Document(CHAPTER_FILE)
    paragraphs = all_paragraphs(doc)

    # Собираем цвета по параграфам.
    color_by_paragraph: dict[int, dict[int, RGBColor]] = defaultdict(dict)

    for item in issues["broken_links"]:
        if item["number"] is not None:
            color_by_paragraph[item["paragraph"]][item["number"]] = RED
        else:
            # Для URL-ссылок номер shown локальный; красим по номеру из shown.
            num = re.sub(r"[^\d]", "", item["shown"])
            if num:
                color_by_paragraph[item["paragraph"]][int(num)] = RED

    for item in issues["ambiguous_links"]:
        if item["number"] is not None:
            color_by_paragraph[item["paragraph"]][item["number"]] = ORANGE
        else:
            num = re.sub(r"[^\d]", "", item["shown"])
            if num:
                color_by_paragraph[item["paragraph"]][int(num)] = ORANGE

    colored = 0
    for p_index, color_map in color_by_paragraph.items():
        if p_index >= len(paragraphs):
            continue
        colored += colorize_citations_in_paragraph(paragraphs[p_index], color_map)

    out_file.parent.mkdir(parents=True, exist_ok=True)
    doc.save(out_file)
    return {"colored": colored, "file": out_file.name}


def highlight_paragraph(paragraph, color: WD_COLOR_INDEX) -> None:
    for run in paragraph.runs:
        run.font.highlight_color = color


def mark_bibliography(issues: dict, out_file: Path) -> dict:
    doc = Document(BIBLIO_FILE)
    paragraphs = all_paragraphs(doc)

    unused_indexes = {e["index"] for e in issues["unused_sources"]}
    ambiguous_indexes = set()
    for item in issues["ambiguous_links"]:
        for e in item["found"]:
            ambiguous_indexes.add(e["index"])

    highlighted_unused = 0
    highlighted_conflict = 0
    for i in sorted(unused_indexes | ambiguous_indexes):
        if i >= len(paragraphs):
            continue
        if i in ambiguous_indexes:
            highlight_paragraph(paragraphs[i], WD_COLOR_INDEX.TURQUOISE)
            highlighted_conflict += 1
        else:
            highlight_paragraph(paragraphs[i], WD_COLOR_INDEX.YELLOW)
            highlighted_unused += 1

    out_file.parent.mkdir(parents=True, exist_ok=True)
    doc.save(out_file)
    return {
        "unused": highlighted_unused,
        "conflict": highlighted_conflict,
        "file": out_file.name,
    }


def write_report(issues: dict) -> None:
    s = issues["summary"]
    lines = [
        "# Проверка соответствия ссылок и источников",
        "",
        LEGEND,
        "",
        "## Сводка",
        f"- Ссылок в тексте: {s['links_total']}",
        f"- Ссылок в порядке: {s['links_ok']}",
        f"- Ссылок без источника: {s['links_broken']}",
        f"- Неоднозначных ссылок: {s['links_ambiguous']}",
        f"- Записей списка: {s['sources_total']}",
        f"- Используемых записей: {s['sources_used']}",
        f"- Неиспользуемых записей: {s['sources_unused']}",
        f"- Записей без маркеров: {s['sources_without_markers']}",
        "",
        "## Ссылки без источника",
    ]
    if issues["broken_links"]:
        for item in issues["broken_links"]:
            lines.append(
                f"- [{item['section']}] {item['shown']} (параграф {item['paragraph']}): "
                f"{item['reason']}. {item['context'][:120]}"
            )
    else:
        lines.append("- нет")

    lines += ["", "## Неоднозначные ссылки"]
    if issues["ambiguous_links"]:
        for item in issues["ambiguous_links"]:
            indexes = ", ".join(str(e["index"]) for e in item["found"])
            lines.append(
                f"- [{item['section']}] {item['shown']} (параграф {item['paragraph']}): "
                f"{item['reason']} (записи {indexes}). {item['context'][:120]}"
            )
    else:
        lines.append("- нет")

    lines += ["", "## Источники без ссылок"]
    if issues["unused_sources"]:
        for e in issues["unused_sources"]:
            markers = ", ".join(e["markers"]) if e["markers"] else "без номера"
            lines.append(f"- запись {e['index']} ({markers}): {e['text'][:160]}")
    else:
        lines.append("- нет")

    (DATA / "link_issues.md").write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")

    chapter = load_json("chapter1_links.json")
    audit = load_json("chapter1_audit.json")
    biblio = load_json("bibliography1_links.json")

    issues = diagnose(chapter, audit, biblio)

    (DATA / "link_issues.json").write_text(
        json.dumps(issues, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    write_report(issues)

    chapter_info = mark_chapter(issues, OUT_DIR / "Глава1_пометки.docx")
    biblio_info = mark_bibliography(issues, OUT_DIR / "Список_литературы_пометки.docx")

    s = issues["summary"]
    print("Ссылок в тексте:", s["links_total"])
    print("  в порядке:", s["links_ok"])
    print("  без источника:", s["links_broken"])
    print("  неоднозначных:", s["links_ambiguous"])
    print("Записей списка:", s["sources_total"])
    print("  используются:", s["sources_used"])
    print("  без ссылок:", s["sources_unused"])
    print("  без маркеров:", s["sources_without_markers"])
    print("Помечено в главе ссылок:", chapter_info["colored"])
    print("Помечено в списке записей: неиспользуемых", biblio_info["unused"],
          ", конфликтных", biblio_info["conflict"])
    print("Файлы:")
    print(" ", DATA / "link_issues.json")
    print(" ", DATA / "link_issues.md")
    print(" ", OUT_DIR / chapter_info["file"])
    print(" ", OUT_DIR / biblio_info["file"])


if __name__ == "__main__":
    main()
