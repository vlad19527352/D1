#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Извлечение ссылок из DOCX с учётом полей HYPERLINK и закладок.

В главе ссылки оформлены полями HYPERLINK \l "fnN" с отображаемым текстом [n].
Закладки fnN в конце документа содержат URL. В списке литературы маркеры
также ведут на закладки fnN, за которыми стоят URL.

Скрипт строит JSON:
- chapter: разделы, ссылки (раздел, отображаемый номер, закладка, URL)
- bibliography: записи, маркеры (номер, закладка, URL), URL-блок
"""

from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHAPTER_FILE = ROOT / "Глава1.docx"
BIBLIO_FILE = ROOT / "Список использованных источников и литературы для 1 главы.docx"
OUT_DIR = ROOT / "data"

SECTION_PATTERNS = [
    ("intro", re.compile(r"^Введение$")),
    ("s1_1", re.compile(r"^1\.1\.\s")),
    ("s1_2", re.compile(r"^1\.2\.\s")),
    ("s1_3", re.compile(r"^1\.3\.\s")),
    ("s1_4", re.compile(r"^1\.4\.\s")),
    ("conclusion", re.compile(r"^ЗАКЛЮЧЕНИЕ$")),
]

CATEGORY_HINTS = (
    "Нормативные правовые акты Российской Федерации",
    "Монографии и учебные пособия",
    "Диссертационные исследования",
    "Научные статьи и журнальные публикации",
    "Статистические источники и справочные материалы",
    "Интернет-источники и электронные ресурсы",
)


def read_xml(docx_path: Path) -> str:
    with zipfile.ZipFile(docx_path) as z:
        return z.read("word/document.xml").decode("utf-8")


def unescape(text: str) -> str:
    return (
        text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&apos;", "'")
    )


def extract_paragraphs_with_fields(xml: str) -> list[dict]:
    """Возвращает параграфы с текстом и найденными полями HYPERLINK."""
    paragraphs: list[dict] = []
    for m in re.finditer(r"<w:p[ >].*?</w:p>", xml, re.S):
        block = m.group(0)

        # Отображаемый текст параграфа: все w:t подряд
        texts = re.findall(r"<w:t[^>]*>(.*?)</w:t>", block, re.S)
        text = unescape("".join(texts))

        fields: list[dict] = []
        # Поля HYPERLINK \l "fnN" (внутренние ссылки на закладки)
        for fm in re.finditer(
            r'<w:instrText[^>]*>HYPERLINK\s+\\l\s+"([^"]+)"</w:instrText>'
            r'.*?<w:fldChar\s+w:fldCharType="separate"[^>]*/>'
            r'(.*?)<w:fldChar\s+w:fldCharType="end"[^>]*/>',
            block,
            re.S,
        ):
            target = fm.group(1)
            inner = fm.group(2)
            shown = unescape("".join(re.findall(r"<w:t[^>]*>(.*?)</w:t>", inner, re.S)))
            fields.append({"target": target, "shown": shown})

        # Поля HYPERLINK "URL" (внешние ссылки)
        for fm in re.finditer(
            r'<w:instrText[^>]*>HYPERLINK\s+"([^"]+)"</w:instrText>'
            r'.*?<w:fldChar\s+w:fldCharType="separate"[^>]*/>'
            r'(.*?)<w:fldChar\s+w:fldCharType="end"[^>]*/>',
            block,
            re.S,
        ):
            url = fm.group(1)
            inner = fm.group(2)
            shown = unescape("".join(re.findall(r"<w:t[^>]*>(.*?)</w:t>", inner, re.S)))
            fields.append({"target": url, "shown": shown, "external": True})

        paragraphs.append({"index": len(paragraphs), "text": text, "fields": fields})
    return paragraphs


def extract_bookmarks(xml: str) -> dict[str, str]:
    """Карта закладка -> URL (для закладок fnN, за которыми стоит поле HYPERLINK "URL")."""
    result: dict[str, str] = {}
    # Ищем закладку fnN и ближайшее после неё поле HYPERLINK "URL"
    pattern = re.compile(
        r'<w:bookmarkStart[^>]*w:name="(fn\d+)"[^>]*/>'
        r'.*?<w:instrText[^>]*>HYPERLINK\s+"([^"]+)"</w:instrText>',
        re.S,
    )
    for m in pattern.finditer(xml):
        result[m.group(1)] = unescape(m.group(2))
    return result


def detect_section(text: str) -> str | None:
    s = text.strip()
    for sid, pattern in SECTION_PATTERNS:
        if pattern.match(s):
            return sid
    return None


def build_chapter() -> dict:
    xml = read_xml(CHAPTER_FILE)
    paragraphs = extract_paragraphs_with_fields(xml)
    bookmarks = extract_bookmarks(xml)

    current: str | None = None
    sections: list[dict] = []
    for p in paragraphs:
        sid = detect_section(p["text"])
        if sid:
            current = sid
            sections.append({"id": sid, "title": p["text"].strip(), "start": p["index"], "links": []})
            continue
        if current is None:
            continue
        # ссылки в параграфе
        for f in p["fields"]:
            if f.get("external"):
                continue
            target = f["target"]
            if not target.startswith("fn"):
                continue
            url = bookmarks.get(target, "")
            sections[-1]["links"].append(
                {
                    "paragraph": p["index"],
                    "shown": f["shown"],
                    "target": target,
                    "url": url,
                }
            )
    return {"file": CHAPTER_FILE.name, "bookmarks": bookmarks, "sections": sections}


def build_bibliography() -> dict:
    xml = read_xml(BIBLIO_FILE)
    paragraphs = extract_paragraphs_with_fields(xml)
    bookmarks = extract_bookmarks(xml)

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

        markers: list[dict] = []
        for f in p["fields"]:
            if f.get("external"):
                continue
            target = f["target"]
            if not target.startswith("fn"):
                continue
            markers.append(
                {
                    "shown": f["shown"],
                    "target": target,
                    "url": bookmarks.get(target, ""),
                }
            )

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

    return {
        "file": BIBLIO_FILE.name,
        "bookmarks": bookmarks,
        "entries": entries,
        "urls": urls,
    }


def main() -> None:
    chapter = build_chapter()
    bibliography = build_bibliography()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "chapter1_links.json").write_text(
        json.dumps(chapter, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT_DIR / "bibliography1_links.json").write_text(
        json.dumps(bibliography, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print("Глава: разделов", len(chapter["sections"]))
    for s in chapter["sections"]:
        print(f"  {s['id']}: ссылок {len(s['links'])}, закладок {len({l['target'] for l in s['links']})}")
    print("Список: записей", len(bibliography["entries"]), "URL", len(bibliography["urls"]))
    print("Закладок в главе:", len(chapter["bookmarks"]))
    print("Закладок в списке:", len(bibliography["bookmarks"]))


if __name__ == "__main__":
    main()
