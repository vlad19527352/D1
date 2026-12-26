#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Черновое сопоставление ссылок текста с записями списка литературы.

Сигналы:
1. Для введения и заключения ссылки оформлены простым текстом [n] —
   используем номер как сквозной (1–35, 36–80).
2. Для разделов 1.1–1.4 ссылки оформлены полями HYPERLINK на закладки fnN.
   Сопоставляем по URL (если совпадает) и по ключевым словам контекста.

Результат: data/link_matches.json — для каждой уникальной ссылки
(раздел + отображаемый номер + URL) список кандидатов с оценкой.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

STOPWORDS = {
    "который", "которая", "которое", "которые", "которых", "которым", "которыми",
    "этот", "эта", "это", "эти", "этих", "этим", "этими", "того", "тому", "тем",
    "быть", "был", "была", "было", "были", "будет", "будут", "есть", "бывает",
    "также", "так", "как", "что", "чтобы", "при", "для", "или", "либо", "если",
    "его", "её", "их", "они", "она", "оно", "мы", "вы", "он", "она", "оно",
    "этом", "этого", "этой", "эту", "эти", "все", "всех", "всем", "всеми",
    "может", "могут", "должен", "должна", "должно", "должны", "является",
    "являются", "позволяет", "позволяют", "обеспечивает", "обеспечивают",
    "наиболее", "более", "менее", "между", "через", "после", "перед", "над",
    "под", "при", "про", "без", "для", "из", "от", "до", "по", "на", "в", "во",
    "с", "со", "к", "ко", "о", "об", "обо", "у", "за", "и", "а", "но", "не", "ни",
    "же", "ли", "бы", "то", "вот", "это", "этот", "эта", "это", "эти",
    "россии", "российской", "российская", "российский", "российского",
    "российской", "российскую", "российской", "российских", "российские",
    "туризма", "туризм", "туристской", "туристская", "туристский", "туристского",
    "туристической", "туристическая", "туристический", "туристического",
    "государственной", "государственная", "государственный", "государственного",
    "политики", "политика", "политику", "политике", "политикой",
    "развития", "развитие", "развитию", "развитием",
    "сфере", "сфера", "сферы", "сферу", "сферой",
    "региональной", "региональная", "региональный", "регионального",
    "региона", "регион", "регионов", "регионы", "регионах", "региональном",
    "статья", "статьи", "монография", "учебник", "пособие", "дис", "канд", "экон", "наук",
}


def normalize(text: str) -> list[str]:
    text = text.lower().replace("ё", "е")
    tokens = re.findall(r"[а-яa-z]{4,}", text)
    result = []
    for t in tokens:
        if t in STOPWORDS:
            continue
        # простая обрезка окончаний
        if len(t) > 6:
            t = t[:5]
        result.append(t)
    return result


def load_json(name: str):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def main() -> None:
    chapter = load_json("chapter1_links.json")
    biblio = load_json("bibliography1_links.json")
    audit = load_json("chapter1_audit.json")

    # Текст параграфов для контекста
    paragraphs = {p["index"]: p["text"] for p in audit["paragraphs"]}

    # Записи списка с токенами
    entries = []
    for e in biblio["entries"]:
        entries.append(
            {
                "index": e["index"],
                "text": e["text"],
                "category": e["category"],
                "markers": [m["shown"] for m in e["markers"]],
                "urls": [m["url"] for m in e["markers"] if m["url"]],
                "tokens": normalize(e["text"]),
            }
        )

    # Для введения и заключения используем текстовые ссылки из audit
    simple_links = []
    for sec in audit["sections"]:
        if sec["id"] in ("intro", "conclusion"):
            for c in sec["citations"]:
                for n in c["numbers"]:
                    simple_links.append(
                        {
                            "section": sec["id"],
                            "shown": f"[{n}]",
                            "number": n,
                            "paragraph": c["paragraph"],
                            "context": c["context"],
                        }
                    )

    # Для 1.1–1.4 — поля HYPERLINK
    hyper_links = []
    for sec in chapter["sections"]:
        if sec["id"] in ("intro", "conclusion"):
            continue
        for l in sec["links"]:
            hyper_links.append(
                {
                    "section": sec["id"],
                    "shown": l["shown"],
                    "target": l["target"],
                    "url": l["url"],
                    "paragraph": l["paragraph"],
                    "context": paragraphs.get(l["paragraph"], ""),
                }
            )

    # Группируем уникальные ссылки: раздел + shown (+ url для 1.1–1.4)
    unique: dict[tuple, dict] = {}
    for l in hyper_links:
        key = (l["section"], l["shown"], l["url"])
        if key not in unique:
            unique[key] = {
                "section": l["section"],
                "shown": l["shown"],
                "url": l["url"],
                "count": 0,
                "contexts": [],
            }
        unique[key]["count"] += 1
        if len(unique[key]["contexts"]) < 3:
            unique[key]["contexts"].append(l["context"][:400])

    # Сопоставление по ключевым словам
    matches = []
    for key, item in unique.items():
        ctx_tokens = Counter()
        for ctx in item["contexts"]:
            ctx_tokens.update(normalize(ctx))

        candidates = []
        for e in entries:
            # пересечение токенов
            common = set(ctx_tokens) & set(e["tokens"])
            if not common:
                continue
            score = sum(ctx_tokens[t] for t in common)
            # бонус за URL
            url_bonus = 0
            if item["url"] and item["url"] in e["urls"]:
                url_bonus = 50
            candidates.append(
                {
                    "entry_index": e["index"],
                    "entry_text": e["text"],
                    "markers": e["markers"],
                    "score": score + url_bonus,
                    "common": sorted(common)[:10],
                }
            )
        candidates.sort(key=lambda x: x["score"], reverse=True)
        matches.append(
            {
                "section": item["section"],
                "shown": item["shown"],
                "url": item["url"],
                "count": item["count"],
                "candidates": candidates[:5],
            }
        )

    # Простые ссылки (введение/заключение) — по номеру
    simple_matches = []
    for l in simple_links:
        # ищем записи с маркером, равным номеру
        cands = [e for e in entries if f"[{l['number']}]" in e["markers"]]
        simple_matches.append(
            {
                "section": l["section"],
                "shown": l["shown"],
                "number": l["number"],
                "paragraph": l["paragraph"],
                "context": l["context"][:300],
                "candidates": [
                    {"entry_index": e["index"], "entry_text": e["text"], "markers": e["markers"]}
                    for e in cands
                ],
            }
        )

    out = {
        "simple": simple_matches,
        "hyper": matches,
    }
    (DATA / "link_matches.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print("Простых ссылок (введение/заключение):", len(simple_matches))
    print("Уникальных гиперссылок (1.1–1.4):", len(matches))
    print("С кандидатами по словам:", sum(1 for m in matches if m["candidates"]))
    print("Без кандидатов:", sum(1 for m in matches if not m["candidates"]))
    print("Файл:", DATA / "link_matches.json")


if __name__ == "__main__":
    main()
