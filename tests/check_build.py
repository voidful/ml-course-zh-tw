#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
CONTENT = ROOT / "content"

report = json.loads((ROOT / "build-report.json").read_text("utf-8"))
chapters = json.loads((SITE / "data" / "chapters.json").read_text("utf-8"))
provenance = json.loads((SITE / "data" / "provenance.json").read_text("utf-8"))
refs = json.loads((SITE / "data" / "references.json").read_text("utf-8"))
editorial = json.loads((SITE / "reports" / "editorial-review.json").read_text("utf-8"))
manifest = json.loads((CONTENT / "manifest.json").read_text("utf-8"))

assert report["chapters"] == 20 == len(chapters), "Expected exactly 20 chapters"
assert report["chapter_html_files"] == 20, "Missing interactive chapter fragments"
assert report["static_chapter_pages"] == 20, "Missing no-JavaScript chapter pages"
assert report["editorial_status"] == "pass", "Editorial audit did not pass"
assert report["editorial_sentences_reviewed"] >= 800, "Sentence audit coverage regressed"
assert editorial["errors"] == 0 and editorial["warnings"] == 0, "Editorial issues remain"
assert editorial["chapters"] == 20, "Editorial report chapter count mismatch"
assert len(editorial["chapter_files"]) == 20, "Editorial file hashes are incomplete"
assert len({c["slug"] for c in chapters}) == 20, "Duplicate chapter slug"
assert [c["id"] for c in chapters] == [c["id"] for c in manifest["chapters"]], "Manifest order drift"
assert all(c["objectives"] for c in chapters), "Missing chapter objectives"
assert all(c["source_sections"] for c in chapters), "Missing source-topic mapping"
assert all(c["editorial_status"] == "sentence-reviewed" for c in chapters), "Review state drift"
assert all(c["quiz"]["answer"] < len(c["quiz"]["options"]) for c in chapters), "Invalid quiz answer"
assert len(refs) >= 25, "Research reference set is unexpectedly small"
assert provenance["source"]["repository_snapshot"], "Missing source repository snapshot"
assert provenance["source"]["release"] == "v1.2.4", "Unexpected source release"
assert provenance["source"]["license"] == "CC BY-NC-SA 4.0", "Missing source license"
assert provenance["editorial"]["sentences_reviewed"] == editorial["sentences_reviewed"], "Editorial provenance mismatch"
assert (SITE / "index.html").exists(), "Missing site index"
assert (SITE / "research.html").exists(), "Missing research page"
assert (SITE / ".nojekyll").exists(), "Missing .nojekyll marker"
assert (SITE / "docs" / "EDITORIAL_POLICY.md").exists(), "Missing editorial policy"
assert (SITE / "docs" / "PUBLISHING.md").exists(), "Missing publishing guide"
assert (SITE / "data" / "content-manifest.json").exists(), "Missing published content manifest"
assert not (SITE / "data" / "editorial-review.json").exists(), "Stale editorial report leaked into data/"

for name, expected in editorial["chapter_files"].items():
    actual = hashlib.sha256((CONTENT / name).read_bytes()).hexdigest()
    assert actual == expected, f"Chapter changed after editorial audit: {name}"

# The shell and generated prose must retain reviewed Taiwan terminology exactly.
all_generated = [
    (SITE / "index.html").read_text("utf-8"),
    (SITE / "assets" / "app.js").read_text("utf-8"),
]
for chapter in chapters:
    fragment = SITE / chapter["html_path"]
    static_page = SITE / "read" / f"{chapter['slug']}.html"
    assert fragment.exists(), f"Missing fragment: {fragment}"
    assert static_page.exists(), f"Missing static page: {static_page}"
    fragment_text = fragment.read_text("utf-8")
    static_text = static_page.read_text("utf-8")
    all_generated.extend([fragment_text, static_text])
    assert not re.search(r"<script\b", fragment_text, re.I), f"Source script tag in {chapter['source']}"
    assert not re.search(r"<script\b", static_text, re.I), f"Static chapter runs JavaScript: {chapter['slug']}"
    soup = BeautifulSoup(static_text, "html.parser")
    assert soup.html and soup.html.get("lang") == "zh-Hant-TW", f"Wrong lang: {chapter['slug']}"
    assert len(soup.find_all("main")) == 1, f"Static chapter needs one main: {chapter['slug']}"
    assert len(soup.find_all("h1")) == 1, f"Static chapter needs one H1: {chapter['slug']}"
    assert soup.find("meta", attrs={"name": "viewport"}), f"Missing viewport: {chapter['slug']}"

combined = "\n".join(all_generated)
for forbidden in (
    "数据", "信息", "代码", "软件", "默认", "点击", "加载", "保存",
    "噪聲", "全局", "同比", "演演算法", "平平均值", "安全形落",
):
    assert forbidden not in combined, f"Forbidden or corrupted term remains: {forbidden}"

# The interactive entry point must expose a complete no-JavaScript fallback.
index = BeautifulSoup((SITE / "index.html").read_text("utf-8"), "html.parser")
noscript = index.find("noscript")
assert noscript is not None, "Missing no-JavaScript fallback"
assert len(noscript.find_all("a")) == 20, "No-JavaScript index does not cover all chapters"

print(json.dumps({
    "status": "ok",
    "chapters": len(chapters),
    "sentences_reviewed": editorial["sentences_reviewed"],
    "static_chapter_pages": report["static_chapter_pages"],
    "reference_records": len(refs),
    "remaining_simplified_sentinels": len(report["traditional_chinese_sentinel_hits"]),
}, ensure_ascii=False, indent=2))
