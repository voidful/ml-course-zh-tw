#!/usr/bin/env python3
"""Compile the reviewed Traditional Chinese LeeDL corpus into a static website.

The compiler reads only files declared in content/manifest.json. It keeps the
course adaptation, interaction metadata, research notes, and provenance as
separate review surfaces. The output has no runtime CDN dependency.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path
from typing import Any

try:
    import markdown
    from bs4 import BeautifulSoup
    from latex2mathml.converter import convert as latex_to_mathml
    from opencc import OpenCC
except ImportError as exc:  # pragma: no cover - dependency message is the useful output.
    print(f"Missing dependency: {exc}. Run: pip install -r requirements.txt", file=sys.stderr)
    raise

from quizzes import FALLBACK, QUIZ_BANK
from references import REFERENCES
from terminology import GLOSSARY, PHRASE_MAP, SIMPLIFIED_SENTINELS

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
DATA = SITE / "data"
CHAPTER_HTML = DATA / "chapters"
STATIC_CHAPTERS = SITE / "read"
CONTENT = ROOT / "content"
REPORTS = ROOT / "reports"

PROTECTED_RE = re.compile(
    r"(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|\$\$[\s\S]*?\$\$|(?<!\\)\$[^$\n]+(?<!\\)\$|https?://[^\s<>)]+)",
    re.MULTILINE,
)
DISPLAY_MATH_RE = re.compile(r"\$\$([\s\S]*?)\$\$", re.MULTILINE)
INLINE_MATH_RE = re.compile(r"(?<!\\)\$([^$\n]+?)(?<!\\)\$")
CHINESE_RE = re.compile(r"[\u3400-\u9fff]")
WORD_RE = re.compile(r"\b[\w'-]+\b")
INTERACTION_KINDS = {"regression", "softmax", "convolution", "attention", "diffusion", "return"}


@dataclass(frozen=True)
class Chapter:
    id: str
    slug: str
    title: str
    source: str
    source_sections: list[str]
    order: int
    html_path: str
    text: str
    headings: list[dict[str, Any]]
    objectives: list[str]
    quiz: dict[str, Any]
    topics: list[str]
    references: list[dict[str, Any]]
    interaction: dict[str, Any] | None
    word_count: int
    minutes: int
    editorial_status: str


def git(*args: str, cwd: Path = ROOT) -> str:
    try:
        return subprocess.check_output(
            ["git", *args], cwd=cwd, text=True, stderr=subprocess.DEVNULL
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_manifest(source: Path) -> dict[str, Any]:
    path = source / "manifest.json"
    if not path.is_file():
        raise SystemExit(f"Missing content manifest: {path}")
    try:
        manifest = json.loads(path.read_text("utf-8"))
    except json.JSONDecodeError as exc:
        raise SystemExit(f"Invalid content manifest: {exc}") from exc
    chapters = manifest.get("chapters")
    if not isinstance(chapters, list) or not chapters:
        raise SystemExit("content/manifest.json must contain a non-empty chapters list")
    if len(chapters) != 20:
        raise SystemExit(f"Expected 20 reviewed chapters, found {len(chapters)}")
    seen_ids: set[str] = set()
    seen_slugs: set[str] = set()
    seen_files: set[str] = set()
    required = {
        "id", "slug", "title", "file", "topics", "source_sections", "objectives"
    }
    for index, item in enumerate(chapters, 1):
        if not isinstance(item, dict) or required - set(item):
            missing = sorted(required - set(item if isinstance(item, dict) else {}))
            raise SystemExit(f"Chapter {index} is missing fields: {missing}")
        for field, seen in (("id", seen_ids), ("slug", seen_slugs), ("file", seen_files)):
            value = str(item[field])
            if value in seen:
                raise SystemExit(f"Duplicate chapter {field}: {value}")
            seen.add(value)
        chapter_path = (source / str(item["file"])).resolve()
        try:
            chapter_path.relative_to(source.resolve())
        except ValueError as exc:
            raise SystemExit(f"Chapter path escapes content root: {item['file']}") from exc
        if not chapter_path.is_file():
            raise SystemExit(f"Missing chapter file: {chapter_path}")
        interaction = item.get("interaction")
        if interaction is not None:
            if not isinstance(interaction, dict):
                raise SystemExit(f"Chapter {item['slug']} interaction must be an object")
            interaction_required = {"kind", "formula_index", "title", "fallback"}
            if interaction_required - set(interaction):
                missing = sorted(interaction_required - set(interaction))
                raise SystemExit(f"Chapter {item['slug']} interaction is missing: {missing}")
            if interaction["kind"] not in INTERACTION_KINDS:
                raise SystemExit(f"Unknown interaction kind: {interaction['kind']}")
            if not isinstance(interaction["formula_index"], int) or interaction["formula_index"] < 0:
                raise SystemExit(f"Invalid formula_index for {item['slug']}")
    return manifest


def protect_and_convert(text: str, converter: OpenCC) -> str:
    protected: list[str] = []

    def stash(match: re.Match[str]) -> str:
        protected.append(match.group(0))
        return f"\x00PROTECTED{len(protected) - 1}\x00"

    converted = PROTECTED_RE.sub(stash, text)
    converted = converter.convert(converted)
    for old, new in PHRASE_MAP.items():
        converted = converted.replace(old, new)
    for index, value in enumerate(protected):
        converted = converted.replace(f"\x00PROTECTED{index}\x00", value)
    return converted


def render_math(text: str) -> str:
    """Convert TeX to native MathML without a runtime network dependency."""

    def convert(tex: str, display: str) -> str:
        try:
            return latex_to_mathml(tex, display=display)
        except Exception as exc:
            raise SystemExit(f"Invalid TeX expression {tex!r}: {exc}") from exc

    def display(match: re.Match[str]) -> str:
        tex = match.group(1).strip()
        escaped = html.escape(tex)
        return (
            f'\n<div class="math-display">'
            f'<div class="math-scroll" tabindex="0">{convert(tex, "block")}</div>'
            f'<details class="math-source"><summary>TeX 原文</summary>'
            f'<pre aria-label="TeX 原始碼"><code class="language-tex">{escaped}</code></pre>'
            f'</details></div>\n'
        )

    def inline(match: re.Match[str]) -> str:
        tex = match.group(1).strip()
        return (
            f'<span class="math-inline">'
            f'{convert(tex, "inline")}</span>'
        )

    text = DISPLAY_MATH_RE.sub(display, text)
    return INLINE_MATH_RE.sub(inline, text)


def markdown_to_html(text: str, title: str) -> str:
    source = render_math(text)
    rendered = markdown.markdown(
        source,
        extensions=[
            "extra", "admonition", "attr_list", "def_list", "fenced_code",
            "footnotes", "md_in_html", "sane_lists", "tables", "toc", "codehilite",
        ],
        extension_configs={
            "toc": {"permalink": True, "permalink_title": "此節連結"},
            "codehilite": {"guess_lang": False, "noclasses": False},
        },
    )
    soup = BeautifulSoup(rendered, "html.parser")

    # The application shell already exposes the single page-level H1.
    first_h1 = soup.find("h1")
    if first_h1:
        rendered_title = first_h1.get_text(" ", strip=True).replace("¶", "").strip()
        if rendered_title != title:
            raise SystemExit(
                f"Chapter H1 does not match manifest title: {rendered_title!r} != {title!r}"
            )
        first_h1.decompose()

    for unsafe in soup.find_all(["script", "style", "object", "embed", "base", "iframe"]):
        unsafe.decompose()
    for tag in soup.find_all(True):
        for attribute in list(tag.attrs):
            if attribute.lower().startswith("on"):
                del tag.attrs[attribute]
        for attribute in ("href", "src"):
            value = str(tag.get(attribute, "")).strip().lower()
            if value.startswith(("javascript:", "vbscript:", "data:text/html")):
                del tag.attrs[attribute]
    for anchor in soup.find_all("a"):
        href = str(anchor.get("href", ""))
        if href.startswith(("http://", "https://")):
            anchor["target"] = "_blank"
            anchor["rel"] = "noopener noreferrer"
    for image in soup.find_all("img"):
        image["loading"] = "lazy"
        if "alt" not in image.attrs:
            image["alt"] = ""
    for table in list(soup.find_all("table")):
        wrapper = soup.new_tag("div", attrs={"class": "table-scroll", "tabindex": "0"})
        table.wrap(wrapper)
    for pre in soup.find_all("pre"):
        pre["tabindex"] = "0"
    return str(soup)


def plain_text(html_text: str) -> str:
    return BeautifulSoup(html_text, "html.parser").get_text(" ", strip=True)


def headings_from_html(html_text: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(html_text, "html.parser")
    headings: list[dict[str, Any]] = []
    for heading in soup.find_all(re.compile(r"^h[2-4]$")):
        headings.append(
            {
                "level": int(heading.name[1]),
                "id": str(heading.get("id", "")),
                "text": heading.get_text(" ", strip=True).replace("¶", ""),
            }
        )
    return headings


def quiz_text(value: str) -> str:
    """Treat prose as text, converting only delimited inline math."""
    chunks = []
    pos = 0
    for match in INLINE_MATH_RE.finditer(value):
        chunks.append(html.escape(value[pos:match.start()]))
        chunks.append(render_math(match.group()))
        pos = match.end()
    chunks.append(html.escape(value[pos:]))
    return "".join(chunks)


def prepare_quiz(slug: str, title: str, text: str) -> dict[str, Any]:
    matches = [quiz for quiz in QUIZ_BANK if quiz.get("slug") == slug]
    if len(matches) > 1:
        raise ValueError(f"Multiple quizzes assigned to {slug}")
    quiz = matches[0].copy() if matches else select_quiz(title, text)
    # Saved choices are meaningful only for this exact question and option order.
    content = [quiz[key] for key in ("question", "options", "answer", "explanation")]
    quiz["revision"] = hashlib.sha256(json.dumps(content).encode()).hexdigest()[:16]
    quiz["rendered"] = {
        "question": quiz_text(quiz["question"]),
        "options": [quiz_text(option) for option in quiz["options"]],
        "explanation": quiz_text(quiz["explanation"]),
    }
    return quiz


def select_quiz(title: str, text: str) -> dict[str, Any]:
    haystack = f"{title} {text[:12000]}".lower()
    scored: list[tuple[int, dict[str, Any]]] = []
    for quiz in QUIZ_BANK:
        score = sum(
            4 if keyword.lower() in title.lower() else 1
            for keyword in quiz["keywords"]
            if keyword.lower() in haystack
        )
        if score:
            scored.append((score, quiz))
    if not scored:
        return FALLBACK.copy()
    scored.sort(key=lambda item: item[0], reverse=True)
    return scored[0][1].copy()


def select_references(topics: list[str], limit: int = 5) -> list[dict[str, Any]]:
    topic_set = set(topics)
    matching: list[tuple[int, int, dict[str, Any]]] = []
    for reference in REFERENCES:
        overlap = len(topic_set.intersection(reference["topics"]))
        if overlap:
            matching.append((overlap, int(reference["year"]), reference))
    if not matching:
        return []

    # Keep one foundational paper, then prefer strong topical overlap and recency.
    foundational = min(matching, key=lambda item: (-item[0], item[1]))[2]
    recent = sorted(matching, key=lambda item: (item[0], item[1]), reverse=True)
    chosen: list[dict[str, Any]] = [foundational]
    for _, _, reference in recent:
        if reference["id"] not in {item["id"] for item in chosen}:
            chosen.append(reference)
        if len(chosen) >= limit:
            break
    output: list[dict[str, Any]] = []
    for reference in chosen:
        item = reference.copy()
        item["validation"] = {
            "status": "curated-primary-source",
            "checked": str(date.today()),
            "validated": False,
        }
        output.append(item)
    return output


def load_editorial_report() -> dict[str, Any]:
    path = REPORTS / "editorial-review.json"
    if not path.is_file():
        raise SystemExit("Missing reports/editorial-review.json. Run scripts/editorial_audit.py first.")
    report = json.loads(path.read_text("utf-8"))
    if report.get("status") != "pass" or report.get("errors") or report.get("warnings"):
        raise SystemExit("Editorial audit has unresolved errors or warnings.")
    if report.get("chapters") != 20:
        raise SystemExit("Editorial report does not cover all 20 chapters.")
    chapter_files = report.get("chapter_files")
    if not isinstance(chapter_files, dict) or len(chapter_files) != 20:
        raise SystemExit("Editorial report is missing the 20 chapter file hashes.")
    return report


def render_static_lab(chapter: Chapter) -> str:
    """Provide a meaningful snapshot when the interactive application is unavailable."""
    if chapter.interaction is None:
        return ""
    title = str(chapter.interaction["title"])
    explanation = str(chapter.interaction["fallback"])
    title_id = f"static-lab-{chapter.slug}"
    return (
        f'<aside class="static-lab-fallback" aria-labelledby="{html.escape(title_id)}">'
        '<p class="panel-kicker">互動視覺化的靜態解讀</p>'
        f'<h2 id="{html.escape(title_id)}">{html.escape(title)}</h2>'
        f'<p>{html.escape(explanation)}</p>'
        '<p><a href="../">回到互動版操作並驗證你的預測</a></p>'
        '</aside>'
    )


def inject_static_lab(chapter: Chapter, source_html: str) -> str:
    fallback = render_static_lab(chapter)
    if not fallback:
        return source_html
    soup = BeautifulSoup(source_html, "html.parser")
    formulas = soup.select(".math-display")
    index = int(chapter.interaction["formula_index"]) if chapter.interaction else 0
    if index >= len(formulas):
        raise SystemExit(f"Interaction target formula is missing: {chapter.slug} index {index}")
    fragment = BeautifulSoup(fallback, "html.parser")
    formulas[index].insert_after(fragment)
    return str(soup)


def render_static_chapters(chapters: list[Chapter]) -> None:
    if STATIC_CHAPTERS.exists():
        shutil.rmtree(STATIC_CHAPTERS)
    STATIC_CHAPTERS.mkdir(parents=True)
    for chapter in chapters:
        source_html = inject_static_lab(
            chapter, (SITE / chapter.html_path).read_text("utf-8")
        )
        previous = chapters[chapter.order - 1] if chapter.order > 0 else None
        following = chapters[chapter.order + 1] if chapter.order + 1 < len(chapters) else None
        navigation: list[str] = []
        if previous:
            navigation.append(
                f'<a href="{html.escape(previous.slug)}.html">上一章：{html.escape(previous.title)}</a>'
            )
        navigation.append('<a href="../">返回互動版首頁</a>')
        if following:
            navigation.append(
                f'<a href="{html.escape(following.slug)}.html">下一章：{html.escape(following.title)}</a>'
            )
        document = "\n".join(
            [
                "<!doctype html>",
                '<html lang="zh-Hant-TW">',
                "<head>",
                '  <meta charset="utf-8">',
                '  <meta name="viewport" content="width=device-width, initial-scale=1">',
                f'  <meta name="description" content="{html.escape(chapter.title)}。逐句校訂的臺灣繁體中文伴讀稿。">',
                f"  <title>{html.escape(chapter.title)}｜李宏毅深度學習繁中互動版</title>",
                '  <link rel="stylesheet" href="../assets/styles.css">',
                "</head>",
                "<body>",
                '  <main class="standalone-page static-chapter">',
                '    <p class="eyebrow">無 JavaScript 閱讀版</p>',
                f"    <h1>{html.escape(chapter.title)}</h1>",
                '    <p>本頁是逐句校訂的繁中教學重編稿。它依官方章節主題重新組織，不是原書逐字轉錄。</p>',
                f'    <p class="chapter-source">來源檔案：<code>{html.escape(chapter.source)}</code></p>',
                f'    <nav class="static-nav" aria-label="章節導覽">{"".join(navigation)}</nav>',
                f'    <article class="prose">{source_html}</article>',
                f'    <nav class="static-nav" aria-label="章節導覽">{"".join(navigation)}</nav>',
                "  </main>",
                "</body>",
                "</html>",
                "",
            ]
        )
        (STATIC_CHAPTERS / f"{chapter.slug}.html").write_text(document, "utf-8")


def render_index(chapters: list[Chapter]) -> None:
    initial_slug = chapters[0].slug
    fallback_links = "".join(
        f'<li><a href="read/{html.escape(chapter.slug)}.html">{html.escape(chapter.title)}</a></li>'
        for chapter in chapters
    )
    document = f'''<!doctype html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="李宏毅深度學習課程。臺灣繁體中文互動版。">
  <meta name="theme-color" content="#111827">
  <title>李宏毅深度學習。繁中互動版</title>
  <link rel="stylesheet" href="assets/styles.css">
  <script type="module" defer src="assets/app.js"></script>
</head>
<body>
  <noscript><style>#app{{display:none}}</style><main class="standalone-page"><p class="eyebrow">靜態閱讀版</p><h1>李宏毅深度學習。繁中互動版</h1><p>瀏覽器未啟用 JavaScript。下列章節仍可完整閱讀。</p><ol class="nojs-chapters">{fallback_links}</ol></main></noscript>
  <a class="skip-link" href="#lesson">跳至教材內容</a>
  <div id="app" data-initial="{html.escape(initial_slug)}">
    <header class="topbar">
      <button id="menu-toggle" class="icon-button mobile-only" type="button" aria-label="開啟章節導覽">☰</button>
      <a class="brand" href="#/chapter/{html.escape(initial_slug)}"><span class="brand-mark">DL</span><span><strong>李宏毅深度學習</strong><small>繁中互動版</small></span></a>
      <div class="top-actions">
        <button id="search-toggle" class="icon-button" type="button" aria-label="搜尋教材">⌕</button>
        <button id="font-toggle" class="icon-button" type="button" aria-label="調整字級">A</button>
        <button id="theme-toggle" class="icon-button" type="button" aria-label="切換深色模式">◐</button>
      </div>
      <span id="reading-progress" class="reading-progress" aria-hidden="true"></span>
    </header>
    <div class="layout">
      <aside id="sidebar" class="sidebar" aria-label="課程章節">
        <div class="course-progress"><div class="progress-label"><span>課程進度</span><strong id="progress-text">0%</strong></div><div class="progress-track"><span id="progress-bar"></span></div></div>
        <nav id="chapter-nav"></nav>
        <div class="sidebar-links">
          <button id="reset-progress" type="button">重設學習進度</button>
          <a href="research.html">研究更新</a>
          <a href="docs/TERMINOLOGY.md" target="_blank" rel="noopener">術語表</a>
          <a href="reports/EDITORIAL_REVIEW.md" target="_blank" rel="noopener">逐句校訂報告</a>
          <a href="data/provenance.json" target="_blank" rel="noopener">來源版本</a>
        </div>
      </aside>
      <main id="lesson" class="lesson" tabindex="-1"><div class="loading">正在載入教材…</div></main>
      <aside id="toc-panel" class="toc-panel" aria-label="本章目錄"><div class="toc-sticky"><p class="eyebrow">本章目錄</p><nav id="toc"></nav><div id="chapter-meta" class="chapter-meta"></div></div></aside>
    </div>
    <dialog id="search-dialog" class="search-dialog">
      <form method="dialog"><button class="dialog-close" aria-label="關閉搜尋">×</button></form>
      <label for="search-input">搜尋課程</label>
      <input id="search-input" type="search" autocomplete="off" placeholder="輸入概念、公式或術語">
      <div id="search-results" class="search-results"></div>
    </dialog>
    <div id="toast" class="toast" role="status" aria-live="polite"></div>
  </div>
</body>
</html>'''
    (SITE / "index.html").write_text(document, "utf-8")


def render_research_page(references: list[dict[str, Any]]) -> None:
    def card(reference: dict[str, Any]) -> str:
        topics = "、".join(reference["topics"])
        status = reference.get("publication_status")
        evidence = reference.get("evidence_tier")
        checked = reference.get("last_checked")
        details = "".join(
            f'<span class="ref-badge ref-status">{html.escape(str(value))}</span>'
            for value in (status, evidence)
            if value
        )
        checked_line = (
            f'<p class="research-checked">最後複核：{html.escape(str(checked))}</p>'
            if checked else ""
        )
        return f'''<article class="research-entry{' research-latest' if reference['year'] == 2026 else ''}">
  <p class="reference-meta"><span class="ref-badge">{reference['year']}</span><span class="ref-badge">{html.escape(reference['level'])}</span>{details}</p>
  <h3><a href="{html.escape(reference['url'])}" target="_blank" rel="noopener noreferrer">{html.escape(reference['title'])}</a></h3>
  <p>{html.escape(reference['note'])}</p>
  <p class="update-note">主題：{html.escape(topics)}</p>
  {checked_line}
</article>'''

    latest = sorted(
        (reference for reference in references if reference["year"] == 2026),
        key=lambda item: item["title"],
    )
    foundations = sorted(
        (reference for reference in references if reference["year"] != 2026),
        key=lambda item: (item["year"], item["title"]),
        reverse=True,
    )
    checked_dates = [item["last_checked"] for item in latest if item.get("last_checked")]
    cutoff = max(checked_dates, default="2026-07-20")
    accepted = sum(item.get("evidence_tier") == "已接受會議論文" for item in latest)
    preprints = sum(item.get("evidence_tier") == "尚待正式審查" for item in latest)
    document = f'''<!doctype html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="LeeDL 繁中互動版的原始論文與近期研究更新。">
  <title>研究更新｜李宏毅深度學習繁中互動版</title>
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body>
  <main class="standalone-page">
    <p class="eyebrow">獨立補充</p>
    <h1>研究更新與原始論文</h1>
    <p>這一頁把基礎教材與外部更新分開。清單優先連到原始論文頁。年份較新不代表證據較強，閱讀時仍需檢查資料、基線、消融與可重現性。</p>
    <div class="research-summary" aria-label="研究資料摘要">
      <p><strong>{len(latest)}</strong><span>筆 2026 研究</span></p>
      <p><strong>{accepted}</strong><span>篇已接受會議論文</span></p>
      <p><strong>{preprints}</strong><span>篇 preprint</span></p>
      <p><strong>{html.escape(cutoff)}</strong><span>最後人工複核</span></p>
    </div>
    <p><a href="./">返回課程</a></p>
    <section class="research-group" aria-labelledby="research-2026">
      <p class="eyebrow">研究雷達</p>
      <h2 id="research-2026">2026：分清楚發表狀態再讀結論</h2>
      <p>會議論文、工作坊立場論文與 arXiv preprint 分開標示；「2026」只代表複核範圍，不代表品質排序。</p>
      <div class="research-index">{''.join(card(item) for item in latest)}</div>
    </section>
    <section class="research-group" aria-labelledby="research-foundations">
      <p class="eyebrow">演化路徑</p>
      <h2 id="research-foundations">基礎工作與近年方法</h2>
      <p>先讀建立問題與方法的核心來源，再把 2026 更新放回它們所延伸的脈絡。</p>
      <div class="research-index">{''.join(card(item) for item in foundations)}</div>
    </section>
  </main>
</body>
</html>'''
    (SITE / "research.html").write_text(document, "utf-8")


def build(source: Path) -> dict[str, Any]:
    source = source.resolve()
    manifest = load_manifest(source)
    editorial = load_editorial_report()
    for name, expected_digest in editorial["chapter_files"].items():
        chapter_path = source / name
        if not chapter_path.is_file():
            raise SystemExit(f"Editorially reviewed chapter is missing: {chapter_path}")
        actual_digest = sha256(chapter_path)
        if actual_digest != expected_digest:
            raise SystemExit(
                f"Chapter changed after editorial review: {name}. Run scripts/editorial_audit.py again."
            )

    if DATA.exists():
        shutil.rmtree(DATA)
    DATA.mkdir(parents=True)
    CHAPTER_HTML.mkdir(parents=True)

    site_docs = SITE / "docs"
    if site_docs.exists():
        shutil.rmtree(site_docs)
    shutil.copytree(ROOT / "docs", site_docs)

    site_reports = SITE / "reports"
    if site_reports.exists():
        shutil.rmtree(site_reports)
    site_reports.mkdir(parents=True)
    for report_name in ("editorial-review.json", "editorial-sentences.csv", "EDITORIAL_REVIEW.md"):
        source_report = REPORTS / report_name
        if source_report.exists():
            shutil.copy2(source_report, site_reports / report_name)

    converter = OpenCC("s2twp")
    chapters: list[Chapter] = []
    sentinel_hits: list[dict[str, str]] = []
    used_references: dict[str, dict[str, Any]] = {}

    for order, item in enumerate(manifest["chapters"]):
        path = source / item["file"]
        raw = path.read_text("utf-8")
        if str(manifest.get("locale", "")).startswith("zh-Hant"):
            converted = raw
        else:
            converted = protect_and_convert(raw, converter)
        body_html = markdown_to_html(converted, item["title"])
        interaction = item.get("interaction")
        if interaction is not None:
            formula_count = len(BeautifulSoup(body_html, "html.parser").select(".math-display"))
            if interaction["formula_index"] >= formula_count:
                raise SystemExit(
                    f"Interaction target formula is missing: {item['slug']} "
                    f"index {interaction['formula_index']} of {formula_count}"
                )
        text = plain_text(body_html)
        references = select_references(item["topics"])
        for reference in references:
            used_references[reference["id"]] = reference
        for sentinel in SIMPLIFIED_SENTINELS:
            if sentinel in text:
                sentinel_hits.append(
                    {"chapter": item["slug"], "file": item["file"], "term": sentinel}
                )
        han_count = len(CHINESE_RE.findall(text))
        latin_words = len(WORD_RE.findall(text))
        word_count = han_count + latin_words
        minutes = max(2, round(han_count / 380 + latin_words / 210))
        html_path = f"data/chapters/{item['slug']}.html"
        (SITE / html_path).write_text(body_html, "utf-8")
        chapters.append(
            Chapter(
                id=item["id"],
                slug=item["slug"],
                title=item["title"],
                source=item["file"],
                source_sections=list(item["source_sections"]),
                order=order,
                html_path=html_path,
                text=text[:80000],
                headings=headings_from_html(body_html),
                objectives=list(item["objectives"]),
                quiz=prepare_quiz(item["slug"], item["title"], text),
                topics=list(item["topics"]),
                references=references,
                interaction=interaction.copy() if interaction else None,
                word_count=word_count,
                minutes=minutes,
                editorial_status="sentence-reviewed",
            )
        )

    if sentinel_hits:
        raise SystemExit(f"Traditional Chinese sentinel check failed: {sentinel_hits}")

    all_references: list[dict[str, Any]] = []
    for reference in REFERENCES:
        item = reference.copy()
        item["validation"] = {
            "status": "curated-primary-source",
            "checked": str(date.today()),
            "validated": False,
        }
        all_references.append(item)

    (DATA / "chapters.json").write_text(
        json.dumps([asdict(chapter) for chapter in chapters], ensure_ascii=False, indent=2) + "\n",
        "utf-8",
    )
    (DATA / "content-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", "utf-8"
    )
    (DATA / "glossary.json").write_text(
        json.dumps(GLOSSARY, ensure_ascii=False, indent=2) + "\n", "utf-8"
    )
    (DATA / "references.json").write_text(
        json.dumps(all_references, ensure_ascii=False, indent=2) + "\n", "utf-8"
    )
    recent = [reference for reference in all_references if int(reference["year"]) >= 2024]
    (DATA / "recent-candidates.json").write_text(
        json.dumps(
            {
                "status": "curated-static",
                "generated_on": str(date.today()),
                "note": "原始論文候選。發布時仍需逐筆複核版本與研究主張。",
                "items": recent,
            },
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        "utf-8",
    )

    provenance = {
        "schema_version": "1.0",
        "generated_on": str(date.today()),
        "project_commit": git("rev-parse", "HEAD"),
        "project_branch": git("branch", "--show-current"),
        "source": manifest["source"],
        "reference_repositories": manifest["references"],
        "editorial": {
            "scope": manifest["editorial_scope"],
            "status": editorial["status"],
            "chapters": editorial["chapters"],
            "sentences_reviewed": editorial["sentences_reviewed"],
            "report": "reports/editorial-review.json",
            "report_sha256": sha256(REPORTS / "editorial-review.json"),
        },
        "generator": {
            "build_script_sha256": sha256(ROOT / "scripts" / "build.py"),
            "terminology_sha256": sha256(ROOT / "scripts" / "terminology.py"),
            "policy_sha256": sha256(ROOT / "docs" / "EDITORIAL_POLICY.md"),
        },
    }
    (DATA / "provenance.json").write_text(
        json.dumps(provenance, ensure_ascii=False, indent=2) + "\n", "utf-8"
    )

    render_static_chapters(chapters)
    render_index(chapters)
    render_research_page(all_references)
    (SITE / ".nojekyll").write_text("", "utf-8")

    report = {
        "schema_version": "1.0",
        "generated_on": str(date.today()),
        "chapters": len(chapters),
        "chapter_html_files": len(list(CHAPTER_HTML.glob("*.html"))),
        "static_chapter_pages": len(list(STATIC_CHAPTERS.glob("*.html"))),
        "formula_interactions": sum(chapter.interaction is not None for chapter in chapters),
        "editorial_status": editorial["status"],
        "editorial_sentences_reviewed": editorial["sentences_reviewed"],
        "traditional_chinese_sentinel_hits": sentinel_hits,
        "reference_records": len(all_references),
        "recent_reference_records": len(recent),
        "runtime_external_assets": 0,
    }
    (ROOT / "build-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", "utf-8"
    )
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=CONTENT)
    # Kept for compatibility with older commands. Reference versions now live in the manifest.
    parser.add_argument("--reference", type=Path, action="append", default=[])
    args = parser.parse_args()
    report = build(args.source)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
