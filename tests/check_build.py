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
assert report["formula_interactions"] == 6, "Formula interaction coverage regressed"
assert report["editorial_status"] == "pass", "Editorial audit did not pass"
assert report["editorial_sentences_reviewed"] >= 800, "Sentence audit coverage regressed"
assert editorial["errors"] == 0 and editorial["warnings"] == 0, "Editorial issues remain"
assert editorial["chapters"] == 20, "Editorial report chapter count mismatch"
assert len(editorial["chapter_files"]) == 20, "Editorial file hashes are incomplete"
assert len({c["slug"] for c in chapters}) == 20, "Duplicate chapter slug"
assert [c["id"] for c in chapters] == [c["id"] for c in manifest["chapters"]], "Manifest order drift"
assert len({c["quiz"]["question"] for c in chapters}) == len(chapters), "Repeated concept check"
for chapter in chapters:
    quiz = chapter["quiz"]
    assert quiz["slug"] == chapter["slug"], f"Wrong concept check for {chapter['slug']}"
    assert 0 <= quiz["answer"] < len(quiz["options"])
    assert len(set(quiz["options"])) == len(quiz["options"])
    assert len(quiz["revision"]) == 16
    rendered = quiz["rendered"]
    fields = [rendered["question"], *rendered["options"], rendered["explanation"]]
    assert all("$" not in value for value in fields), f"Raw TeX in {chapter['slug']} quiz"
    if "$" in quiz["question"]:
        assert "<math" in rendered["question"]
        assert quiz.get("reading", "").strip(), f"Missing formula reading for {chapter['slug']}"
assert all(c["objectives"] for c in chapters), "Missing chapter objectives"
assert all(c["source_sections"] for c in chapters), "Missing source-topic mapping"
assert all(c["editorial_status"] == "sentence-reviewed" for c in chapters), "Review state drift"
assert all(c["quiz"]["answer"] < len(c["quiz"]["options"]) for c in chapters), "Invalid quiz answer"
interactive_chapters = [chapter for chapter in chapters if chapter.get("interaction")]
expected_interactions = {"regression", "softmax", "convolution", "attention", "diffusion", "return"}
assert len(interactive_chapters) == 6, "Expected six formula-linked chapter interactions"
assert {chapter["interaction"]["kind"] for chapter in interactive_chapters} == expected_interactions
assert len(refs) >= 40, "Research reference set is unexpectedly small"
latest_2026 = [reference for reference in refs if reference["year"] == 2026]
assert len(latest_2026) >= 10, "2026 research radar is incomplete"
assert all(reference.get("publication_status") for reference in latest_2026), "Missing 2026 publication status"
assert all(reference.get("evidence_tier") for reference in latest_2026), "Missing 2026 evidence tier"
assert all(reference.get("last_checked") == "2026-07-20" for reference in latest_2026), "2026 review date drift"
assert len({reference["id"] for reference in refs}) == len(refs), "Duplicate research identifier"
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
math_count = 0
math_source_count = 0
for chapter in chapters:
    fragment = SITE / chapter["html_path"]
    static_page = SITE / "read" / f"{chapter['slug']}.html"
    assert fragment.exists(), f"Missing fragment: {fragment}"
    assert static_page.exists(), f"Missing static page: {static_page}"
    fragment_text = fragment.read_text("utf-8")
    hint = chapter["quiz"]["review_hint"]
    paragraphs = BeautifulSoup(fragment_text, "html.parser").find_all("p")
    assert sum(hint in p.get_text() for p in paragraphs) == 1, f"Ambiguous quiz passage for {chapter['slug']}"
    static_text = static_page.read_text("utf-8")
    all_generated.extend([fragment_text, static_text])
    assert not re.search(r"<script\b", fragment_text, re.I), f"Source script tag in {chapter['source']}"
    assert not re.search(r"<script\b", static_text, re.I), f"Static chapter runs JavaScript: {chapter['slug']}"
    soup = BeautifulSoup(static_text, "html.parser")
    assert soup.html and soup.html.get("lang") == "zh-Hant-TW", f"Wrong lang: {chapter['slug']}"
    assert len(soup.find_all("main")) == 1, f"Static chapter needs one main: {chapter['slug']}"
    assert len(soup.find_all("h1")) == 1, f"Static chapter needs one H1: {chapter['slug']}"
    assert soup.find("meta", attrs={"name": "viewport"}), f"Missing viewport: {chapter['slug']}"
    if chapter.get("interaction"):
        fallback = soup.select_one(".static-lab-fallback")
        assert fallback, f"Missing static lab fallback: {chapter['slug']}"
        formulas = soup.select(".math-display")
        target = formulas[chapter["interaction"]["formula_index"]]
        assert target.find_next_sibling("aside", class_="static-lab-fallback") is not None, (
            f"Static interaction is not adjacent to its formula: {chapter['slug']}"
        )
    fragment_soup = BeautifulSoup(fragment_text, "html.parser")
    math_count += len(fragment_soup.find_all("math"))
    for display_formula in fragment_soup.select(".math-display"):
        assert display_formula.select_one(":scope > .math-scroll > math") is not None, (
            f"Formula is missing its independent scroll viewport: {chapter['slug']}"
        )
        source = display_formula.select_one("details.math-source")
        assert source is not None and not source.has_attr("open"), (
            f"TeX source must start collapsed in {chapter['slug']}"
        )
        assert source.select_one("summary") is not None, f"Missing TeX toggle: {chapter['slug']}"
        assert source.select_one("pre > code.language-tex") is not None, (
            f"Missing TeX code block: {chapter['slug']}"
        )
        math_source_count += 1
    assert not fragment_soup.select(".math-inline > code, .math-display > code:first-child"), (
        f"Unrendered TeX remains in {chapter['slug']}"
    )

assert math_count >= 40, f"Expected rendered MathML formulas, found {math_count}"
assert math_source_count >= 10, f"Expected collapsible TeX source blocks, found {math_source_count}"
app_js = (SITE / "assets" / "app.js").read_text("utf-8")
assert 'labShell("regression"' in app_js
assert 'labShell("softmax"' in app_js
assert 'labShell("convolution"' in app_js
assert 'labShell("attention"' in app_js
assert 'labShell("diffusion"' in app_js
assert 'labShell("return"' in app_js
assert "setupFormulaExplorers" in app_js and "math-explore-toggle" in app_js

research_page = BeautifulSoup((SITE / "research.html").read_text("utf-8"), "html.parser")
assert len(research_page.select(".research-latest")) == len(latest_2026)
assert research_page.select_one("#research-2026")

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
    "formula_interactions": len(interactive_chapters),
    "remaining_simplified_sentinels": len(report["traditional_chinese_sentinel_hits"]),
}, ensure_ascii=False, indent=2))
