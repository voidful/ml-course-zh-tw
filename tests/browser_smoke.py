#!/usr/bin/env python3
from __future__ import annotations

import base64
import json
import os
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
REPORT = ROOT / "reports" / "browser-smoke.json"
DESKTOP = ROOT / "test-results" / "leedl-tw-preview-desktop.png"
MOBILE = ROOT / "test-results" / "leedl-tw-preview-mobile.png"


def browser_fixture() -> dict[str, dict[str, str]]:
    files = [
        "data/chapters.json",
        "data/glossary.json",
        "data/provenance.json",
    ]
    chapters = json.loads((SITE / "data/chapters.json").read_text("utf-8"))
    files.extend(chapter["html_path"] for chapter in chapters)
    payload: dict[str, dict[str, str]] = {}
    for relative in files:
        path = SITE / relative
        content_type = "application/json" if path.suffix == ".json" else "text/html"
        payload[relative] = {
            "body": path.read_text("utf-8"),
            "content_type": f"{content_type}; charset=utf-8",
        }
    return payload


def interactive_document() -> str:
    html = (SITE / "index.html").read_text("utf-8")
    css = (SITE / "assets/styles.css").read_text("utf-8")
    app = (SITE / "assets/app.js").read_text("utf-8").replace("</script>", "<\\/script>")
    encoded = base64.b64encode(
        json.dumps(browser_fixture(), ensure_ascii=False).encode("utf-8")
    ).decode("ascii")
    shim = f"""
<script>
(() => {{
  const binary = atob({json.dumps(encoded)});
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const fixture = JSON.parse(new TextDecoder().decode(bytes));
  const memory = new Map();
  try {{ window.localStorage.getItem('__probe__'); }} catch (_) {{
    Object.defineProperty(window, 'localStorage', {{
      configurable: true,
      value: {{
        getItem: key => memory.has(key) ? memory.get(key) : null,
        setItem: (key, value) => memory.set(String(key), String(value)),
        removeItem: key => memory.delete(String(key)),
        clear: () => memory.clear(),
      }},
    }});
  }}
  window.fetch = async input => {{
    let key = typeof input === 'string' ? input : input.url;
    key = key.replace(/^https?:\\/\\/[^/]+\\//, '').replace(/^\\//, '');
    const record = fixture[key];
    if (!record) return new Response('Not found', {{status: 404}});
    return new Response(record.body, {{
      status: 200,
      headers: {{'content-type': record.content_type}},
    }});
  }};
}})();
</script>
"""
    html = html.replace('<link rel="stylesheet" href="assets/styles.css">', f"<style>{css}</style>")
    html = html.replace('<script type="module" defer src="assets/app.js"></script>', "")
    html = html.replace("</head>", f"{shim}</head>")
    html = html.replace("</body>", f"<script>{app}</script></body>")
    return html


def load_interactive(page: Page, document: str) -> None:
    page.set_content(document, wait_until="load")
    page.wait_for_selector(".chapter-link")
    page.wait_for_selector("h1.lesson-title")


def main() -> int:
    document = interactive_document()
    results: dict[str, object] = {
        "desktop": {},
        "mobile": {},
        "no_javascript": {},
        "external_requests": [],
        "console_errors": [],
    }
    with sync_playwright() as p:
        launch_options: dict[str, object] = {
            "headless": True,
            "args": ["--no-sandbox", "--disable-dev-shm-usage"],
        }
        if executable := os.environ.get("CHROMIUM_EXECUTABLE"):
            launch_options["executable_path"] = executable
        browser = p.chromium.launch(**launch_options)

        desktop = browser.new_context(viewport={"width": 1440, "height": 1000})
        page = desktop.new_page()
        page.on(
            "request",
            lambda request: results["external_requests"].append(request.url)
            if request.url not in {"about:blank"}
            else None,
        )
        page.on(
            "console",
            lambda message: results["console_errors"].append(message.text)
            if message.type == "error"
            else None,
        )
        load_interactive(page, document)
        assert page.locator(".chapter-link").count() == 20
        assert "第 1 章" in page.locator("h1.lesson-title").inner_text()
        assert page.locator("#lesson math").count() >= 1
        tex_toggle = page.locator(".math-source summary").first
        tex_code = page.locator(".math-source pre").first
        assert not tex_code.is_visible()
        tex_toggle.click()
        assert tex_code.is_visible()
        assert tex_code.inner_text().strip()
        assert page.locator(".math-source .copy-code").count() == 0
        tex_toggle.click()
        assert not tex_code.is_visible()
        assert page.locator(".math-explore-toggle").count() == page.locator(".math-display").count()
        formula_toggle = page.locator(".math-explore-toggle").first
        formula_toggle.click()
        formula_panel = page.locator(".math-explorer").first
        assert formula_panel.is_visible()
        formula_panel.locator(".math-symbols button").first.click()
        assert page.locator(".math-term-active").count() >= 1
        assert formula_panel.locator(".math-symbol-note").inner_text().strip()
        formula_toggle.click()
        assert not formula_panel.is_visible()
        assert page.locator('[data-lab="regression"]').count() == 1
        page.locator("#regression-weight").evaluate(
            "el => { el.value = '2'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        page.locator("#regression-bias").evaluate(
            "el => { el.value = '1'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        assert page.locator("#regression-mse").inner_text() == "0.00"
        assert "lab-solved" in (page.locator('[data-lab="regression"]').get_attribute("class") or "")
        page.locator('#regression-points g[data-index="4"]').click()
        assert page.locator("#regression-formula-x").inner_text() == "2"
        assert "平方誤差為 0.00" in page.locator("#regression-point-note").inner_text()
        page.locator('#chapter-nav a[href="#/chapter/deep-learning-foundations"]').click()
        page.wait_for_selector('[data-lab="softmax"]')
        page.locator("#softmax-a").evaluate(
            "el => { el.value = '-3'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        page.locator("#softmax-b").evaluate(
            "el => { el.value = '4'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        assert page.locator("#softmax-prediction").inner_text() == "B"
        assert float(page.locator("#softmax-loss").inner_text()) > 5
        page.locator('#chapter-nav a[href="#/chapter/convolutional-neural-networks"]').click()
        page.wait_for_selector('[data-lab="convolution"]')
        assert page.locator("#convolution-input button").count() == 16
        assert page.locator("#convolution-output button").count() == 9
        page.locator('[data-preset="blur"]').click()
        page.locator('[data-output="4"]').click()
        assert page.locator("#convolution-position").inner_text() == "1,1"
        assert "0.25" in page.locator("#convolution-equation").inner_text()
        page.locator('#chapter-nav a[href="#/chapter/self-attention"]').click()
        page.wait_for_selector('[data-lab="attention"]')
        page.locator(".skip-link").focus()
        page.keyboard.press("Enter")
        assert page.evaluate("location.hash") == "#/chapter/self-attention"
        assert page.evaluate("document.activeElement.id") == "lesson"
        assert page.locator(".quiz-question math msqrt").count() == 1
        assert "平方根" in page.locator(".quiz-question").inner_text()
        assert page.locator(".quiz-options").get_attribute("aria-describedby") == "quiz-question"
        page.locator(".quiz-option input").nth(1).check()
        page.locator(".quiz-submit").click()
        assert "答對" in page.locator(".quiz-status").inner_text()
        page.locator('#chapter-nav a[href="#/chapter/transformer"]').click()
        page.wait_for_function("document.querySelector('.lesson-title').innerText.includes('第 7 章')")
        assert not page.locator(".quiz-feedback").is_visible()
        page.locator("#search-toggle").click()
        for query in ("Self-Attention", "Ｓｅｌｆ－Ａｔｔｅｎｔｉｏｎ", "self attention", "自注意力"):
            page.locator("#search-input").fill(query)
            assert page.locator(".search-result").first.get_attribute("href") == "#/chapter/self-attention"
        page.locator("#search-input").press("Enter")
        page.wait_for_selector('[data-lab="attention"]')
        page.keyboard.press("Tab")
        assert page.locator(".quiz-jump").evaluate("e => e === document.activeElement")
        page.keyboard.press("Enter")
        page.locator(".quiz-review").focus()
        page.keyboard.press("Enter")
        assert "飽和" in page.locator(".quiz-passage").inner_text()
        page.keyboard.press("Tab")
        assert page.locator(".quiz-return").evaluate("e => e === document.activeElement")
        page.keyboard.press("Enter")
        assert page.evaluate("document.activeElement.id") == "quiz"
        assert page.locator(".quiz-option input").nth(1).is_checked()
        assert page.locator(".quiz-feedback").is_visible()
        page.locator(".quiz-retry").click()
        assert page.locator(".quiz-option input:checked").count() == 0
        assert not page.locator(".quiz-feedback").is_visible()
        assert page.locator(".attention-table-wrap").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert page.locator(".attention-cell").count() == 16
        page.locator("#attention-temp").evaluate(
            "el => { el.value = '0.4'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        assert page.locator("#attention-temp-value").inner_text() == "0.4"
        page.locator('#chapter-nav a[href="#/chapter/diffusion-models"]').click()
        page.wait_for_selector('[data-lab="diffusion"]')
        page.locator("#diffusion-step").evaluate(
            "el => { el.value = '100'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        assert "-30.0 dB" in page.locator("#diffusion-snr").inner_text()
        assert page.locator("#diffusion-signal-coefficient").inner_text() == "0.00"
        assert page.locator("#diffusion-noise-coefficient").inner_text() == "1.00"
        page.wait_for_selector("text=雜訊預測器")
        page.locator('#chapter-nav a[href="#/chapter/reinforcement-learning"]').click()
        page.wait_for_selector('[data-lab="return"]')
        page.locator("#return-gamma").evaluate(
            "el => { el.value = '0'; el.dispatchEvent(new Event('input', {bubbles: true})); }"
        )
        assert page.locator("#return-total").inner_text() == "0.00"
        page.locator('[data-preset="immediate"]').click()
        assert page.locator("#return-total").inner_text() == "5.00"
        lesson_text = page.locator("#lesson").inner_text()
        assert "演演算法" not in lesson_text
        assert "平平均值" not in lesson_text
        page.locator("#search-toggle").click()
        page.locator("#search-input").fill("KV cache")
        page.wait_for_selector(".search-result")
        assert page.locator(".search-result").count() >= 1
        page.locator("#search-dialog").evaluate("el => el.close()")
        page.wait_for_function("!document.querySelector('#search-dialog').open")
        page.locator(".complete-button").click()
        assert page.locator(".complete-button").inner_text().startswith("已完成")
        page.screenshot(path=str(DESKTOP), full_page=True)
        results["desktop"] = {
            "status": "pass",
            "chapter_links": 20,
            "search": "pass",
            "progress": "pass",
            "mathml": "pass",
            "collapsible_tex_source": "pass",
            "formula_explorers": "pass",
            "interactive_labs": 6,
            "screenshot": DESKTOP.relative_to(ROOT).as_posix(),
        }
        desktop.close()

        mobile = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        page = mobile.new_page()
        load_interactive(page, document)
        page.locator("#menu-toggle").click()
        assert "open" in (page.locator("#sidebar").get_attribute("class") or "")
        page.locator('#chapter-nav a[href="#/chapter/convolutional-neural-networks"]').click()
        page.wait_for_selector('[data-lab="convolution"]')
        page.locator('[data-output="8"]').click()
        assert page.locator("#convolution-position").inner_text() == "2,2"
        page.locator("#menu-toggle").click()
        page.locator('#chapter-nav a[href="#/chapter/self-attention"]').click()
        page.wait_for_selector('[data-lab="attention"]')
        assert page.locator(".attention-table-wrap").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        mobile_layout = page.evaluate("""() => {
          const rect = document.querySelector('.lesson-hero').getBoundingClientRect();
          return {
            viewport: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            heroLeft: rect.left,
            heroRight: rect.right,
          };
        }""")
        assert mobile_layout["scrollWidth"] <= mobile_layout["viewport"] + 1
        assert mobile_layout["heroLeft"] >= 0
        assert mobile_layout["heroRight"] <= mobile_layout["viewport"] + 1
        page.screenshot(path=str(MOBILE), full_page=True)
        results["mobile"] = {
            "status": "pass",
            "navigation": "pass",
            "interactive_formula": "pass",
            "horizontal_overflow": "none",
            "screenshot": MOBILE.relative_to(ROOT).as_posix(),
        }
        mobile.close()

        nojs = browser.new_context(java_script_enabled=False, viewport={"width": 1024, "height": 768})
        page = nojs.new_page()
        page.set_content((SITE / "index.html").read_text("utf-8"), wait_until="load")
        assert page.locator(".nojs-chapters a").count() == 20
        href = page.locator(".nojs-chapters a").first.get_attribute("href")
        assert href
        page.set_content((SITE / href).read_text("utf-8"), wait_until="load")
        assert "第 1 章" in page.locator("main h1").inner_text()
        assert page.locator("article.prose").count() == 1
        assert page.locator(".static-lab-fallback").count() == 1
        assert page.locator("math").count() >= 1
        results["no_javascript"] = {
            "status": "pass",
            "chapter_links": 20,
            "static_chapter": "pass",
            "mathml": "pass",
            "static_lab_fallback": "pass",
        }
        nojs.close()
        browser.close()

    external = [url for url in results["external_requests"] if not url.startswith("data:")]
    results["external_requests"] = external
    results["status"] = "pass" if not external and not results["console_errors"] else "fail"
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(json.dumps(results, ensure_ascii=False, indent=2))
    return 0 if results["status"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
