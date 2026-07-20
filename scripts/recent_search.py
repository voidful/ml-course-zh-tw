"""Retrieve current-year arXiv candidates from a primary source.

These records are deliberately labelled as candidates. Recency alone is not a quality signal.
"""
from __future__ import annotations

import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date

TOPIC_KEYWORDS = {
    "大型語言模型與推理": ["language model", "llm", "reasoning", "test-time", "inference-time"],
    "注意力與序列模型": ["attention", "state space", "sequence model", "mamba", "long context"],
    "生成模型": ["diffusion", "flow matching", "generative model", "text-to-image", "video generation"],
    "多模態學習": ["multimodal", "vision-language", "audio-language", "video-language"],
    "強化學習與後訓練": ["reinforcement learning", "preference optimization", "post-training", "reward model"],
    "資料與評估": ["data curation", "pretraining data", "benchmark", "evaluation suite", "dataset"],
}


def retrieve_recent_candidates(max_results: int = 80) -> dict:
    year = date.today().year
    start = f"{year}01010000"
    end = f"{year}12312359"
    terms = [
        'all:"large language model"', 'all:"reasoning model"', 'all:"efficient attention"',
        'all:"state space model"', 'all:"diffusion model"', 'all:"flow matching"',
        'all:"vision language model"', 'all:"reinforcement learning"',
        'all:"pretraining data"', 'all:"evaluation benchmark"',
    ]
    search_query = "(" + " OR ".join(terms) + f") AND submittedDate:[{start} TO {end}]"
    params = urllib.parse.urlencode({
        "search_query": search_query,
        "start": 0,
        "max_results": max_results,
        "sortBy": "submittedDate",
        "sortOrder": "descending",
    })
    url = "https://export.arxiv.org/api/query?" + params
    output = {
        "checked_on": str(date.today()),
        "source": "arXiv API",
        "query_year": year,
        "status": "unavailable",
        "method_note": "這是依關鍵字與日期自動產生的候選清單。收錄不代表品質背書，也不會自動覆寫課程內容。",
        "topics": {topic: [] for topic in TOPIC_KEYWORDS},
    }
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "leedl-tw-interactive/0.1 (educational build)"})
        with urllib.request.urlopen(req, timeout=30) as response:
            root = ET.fromstring(response.read())
    except Exception as exc:
        output["error"] = type(exc).__name__
        return output

    ns = {"a": "http://www.w3.org/2005/Atom"}
    seen = set()
    records = []
    for entry in root.findall("a:entry", ns):
        raw_id = entry.findtext("a:id", default="", namespaces=ns)
        arxiv_id = raw_id.rstrip("/").split("/")[-1]
        title = " ".join(entry.findtext("a:title", default="", namespaces=ns).split())
        published = entry.findtext("a:published", default="", namespaces=ns)
        authors = [a.findtext("a:name", default="", namespaces=ns) for a in entry.findall("a:author", ns)]
        if not arxiv_id or not title or arxiv_id in seen:
            continue
        seen.add(arxiv_id)
        records.append({
            "id": f"arxiv:{arxiv_id}",
            "title": title,
            "authors": authors[:6],
            "authors_truncated": len(authors) > 6,
            "published": published,
            "url": f"https://arxiv.org/abs/{arxiv_id}",
            "curation_status": "自動檢索候選",
        })

    for record in records:
        haystack = record["title"].lower()
        for topic, keywords in TOPIC_KEYWORDS.items():
            if any(re.search(r"\b" + re.escape(keyword) + r"\b", haystack) for keyword in keywords):
                if len(output["topics"][topic]) < 8:
                    output["topics"][topic].append(record)
    output["status"] = "ok"
    output["retrieved_records"] = len(records)
    output["classified_records"] = sum(len(items) for items in output["topics"].values())
    return output
