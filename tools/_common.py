# -*- coding: utf-8 -*-
"""Общие пути и низкоуровневые утилиты для скриптов обработки главы.

Все скрипты в этой папке работают с одними и теми же файлами (глава, список
литературы, каталог data/) и читают DOCX через XML, поэтому пути к файлам,
чтение XML, декодирование сущностей и определение разделов вынесены сюда,
чтобы не дублировать их в каждом скрипте.
"""

from __future__ import annotations

import json
import re
import zipfile
from pathlib import Path

# Корень репозитория D1 (на уровень выше папки tools).
ROOT = Path(__file__).resolve().parent.parent
CHAPTER_FILE = ROOT / "Глава1.docx"
BIBLIO_FILE = ROOT / "Список использованных источников и литературы для 1 главы.docx"
DATA_DIR = ROOT / "data"
OUT_DIR = ROOT / "output"
# Промежуточные файлы не должны лежать рядом с итоговыми.
TMP_DIR = OUT_DIR / "_промежуточные"

# Границы разделов главы: id раздела -> регулярное выражение заголовка.
SECTION_PATTERNS = [
    ("intro", re.compile(r"^Введение$")),
    ("s1_1", re.compile(r"^1\.1\.\s")),
    ("s1_2", re.compile(r"^1\.2\.\s")),
    ("s1_3", re.compile(r"^1\.3\.\s")),
    ("s1_4", re.compile(r"^1\.4\.\s")),
    ("conclusion", re.compile(r"^ЗАКЛЮЧЕНИЕ$")),
]


def detect_section(text: str) -> str | None:
    """Возвращает id раздела, если строка — заголовок раздела главы."""
    s = text.strip()
    for sid, pattern in SECTION_PATTERNS:
        if pattern.match(s):
            return sid
    return None


def read_docx_xml(docx_path: Path) -> str:
    """Читает word/document.xml из DOCX без python-docx (порядок сохраняется)."""
    with zipfile.ZipFile(docx_path) as z:
        return z.read("word/document.xml").decode("utf-8")


def unescape_xml(text: str) -> str:
    """Раскрывает основные HTML-сущности, встречающиеся в w:t."""
    return (
        text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&apos;", "'")
    )


def iter_paragraph_blocks(xml: str):
    """Перебирает XML-блоки параграфов <w:p>…</w:p> в порядке документа."""
    return (m.group(0) for m in re.finditer(r"<w:p[ >].*?</w:p>", xml, re.S))


def extract_paragraphs(docx_path: Path) -> list[dict]:
    """Извлекает параграфы (index, text) из word/document.xml.

    Параграфы внутри таблиц тоже попадают сюда; для аудита это нормально.
    """
    xml = read_docx_xml(docx_path)
    paragraphs: list[dict] = []
    for block in iter_paragraph_blocks(xml):
        texts = re.findall(r"<w:t[^>]*>(.*?)</w:t>", block, re.S)
        paragraphs.append({"index": len(paragraphs), "text": unescape_xml("".join(texts))})
    return paragraphs


def load_json(name: str, folder: Path = DATA_DIR):
    """Читает JSON-файл из каталога data/ (или из указанной папки)."""
    return json.loads((folder / name).read_text(encoding="utf-8"))

# Заголовки категорий в списке литературы. В разных скриптах первая категория
# записана с уточнением «Российской Федерации» и без него, поэтому наборы разные.
CATEGORY_HINTS_COMMON = (
    "Монографии и учебные пособия",
    "Диссертационные исследования",
    "Научные статьи и журнальные публикации",
    "Статистические источники и справочные материалы",
    "Интернет-источники и электронные ресурсы",
)
CATEGORY_HINTS_AUDIT = ("Нормативные правовые акты",) + CATEGORY_HINTS_COMMON
CATEGORY_HINTS_LINKS = ("Нормативные правовые акты Российской Федерации",) + CATEGORY_HINTS_COMMON


def is_category_heading(text: str, hints: tuple[str, ...]) -> bool:
    """True, если строка — заголовок категории списка литературы из набора hints."""
    return text.strip() in hints
