const state = {
  chapters: [],
  glossary: [],
  provenance: null,
  current: null,
  completed: new Set(JSON.parse(localStorage.getItem("leedl-progress-v1") || "[]")),
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value = "") => value.replace(/[&<>'"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 1700);
}

function saveProgress() {
  localStorage.setItem("leedl-progress-v1", JSON.stringify([...state.completed]));
  renderProgress();
}

function renderProgress() {
  const total = state.chapters.length || 1;
  const count = state.chapters.filter(c => state.completed.has(c.slug)).length;
  const percent = Math.round(100 * count / total);
  $("#progress-text").textContent = `${percent}%`;
  $("#progress-bar").style.width = `${percent}%`;
  $$(".chapter-link").forEach(link => {
    const done = state.completed.has(link.dataset.slug);
    link.classList.toggle("complete", done);
    const number = $(".chapter-number", link);
    number.textContent = done ? "✓" : String(Number(link.dataset.order) + 1);
  });
}

function renderNavigation() {
  const nav = $("#chapter-nav");
  nav.innerHTML = state.chapters.map(chapter => `
    <a class="chapter-link" data-slug="${escapeHTML(chapter.slug)}" data-order="${chapter.order}" href="#/chapter/${encodeURIComponent(chapter.slug)}">
      <span class="chapter-number">${chapter.order + 1}</span>
      <span>${escapeHTML(chapter.title)}</span>
    </a>`).join("");
  renderProgress();
}

function parseRoute() {
  const raw = location.hash.slice(1);
  const [path, anchor = ""] = raw.split("#", 2);
  const match = path.match(/^\/chapter\/([^/]+)/);
  const fallback = state.chapters[0]?.slug;
  return { slug: decodeURIComponent(match?.[1] || fallback || ""), anchor: decodeURIComponent(anchor || "") };
}

function learningObjectives(chapter) {
  if (Array.isArray(chapter.objectives) && chapter.objectives.length) return chapter.objectives;
  const title = chapter.title;
  const topicText = chapter.topics.length ? chapter.topics.slice(0, 3).join("、") : "核心概念";
  return [
    `用自己的話說明「${title}」所處理的問題、輸入與輸出。`,
    `辨認本章方法的主要假設，並追蹤至少一條由資料到模型輸出的計算路徑。`,
    `以觀念檢核與失敗案例，區分記住術語和真正理解 ${topicText}。`,
  ];
}

function referenceHTML(ref) {
  const validated = ref.validation?.validated;
  const title = ref.validation?.title || ref.title;
  return `<article class="reference-card">
    <div class="reference-meta">
      <span class="ref-badge">${escapeHTML(ref.level)}</span>
      <span class="ref-badge">${ref.year}</span>
      <span class="ref-badge ${validated ? "ref-verified" : ""}">${validated ? "建置時已核對原始頁" : "原始論文策展。請複核版本"}</span>
    </div>
    <h4><a href="${escapeHTML(ref.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(title)}</a></h4>
    <p>${escapeHTML(ref.note)}</p>
  </article>`;
}

function quizHTML(chapter) {
  const q = chapter.quiz;
  return `<section class="quiz-panel" aria-labelledby="quiz-title">
    <p class="panel-kicker">互動版補充</p>
    <h2 id="quiz-title" class="panel-title">觀念檢核</h2>
    <p class="quiz-question">${escapeHTML(q.question)}</p>
    <div class="quiz-options" role="radiogroup" aria-label="答案選項">
      ${q.options.map((option, index) => `<label class="quiz-option"><input type="radio" name="quiz-${escapeHTML(chapter.slug)}" value="${index}"><span>${escapeHTML(option)}</span></label>`).join("")}
    </div>
    <div class="quiz-actions"><button class="primary-button quiz-submit" type="button" disabled>檢查答案</button><span class="quiz-status" aria-live="polite"></span></div>
    <p class="quiz-feedback">${escapeHTML(q.explanation)}</p>
  </section>`;
}

function updatesHTML(chapter) {
  if (!chapter.references.length) return "";
  return `<section class="update-panel" aria-labelledby="updates-title">
    <p class="panel-kicker">近年更新</p>
    <h2 id="updates-title" class="panel-title">把基礎概念連到近期研究</h2>
    <p class="update-note">下列項目由互動版新增。它們用於延伸原課程，不代表原作者在原章節中的推薦順序。論文卡優先連結原始論文頁。</p>
    <div class="reference-list">${chapter.references.map(referenceHTML).join("")}</div>
  </section>`;
}

function neighboringHTML(chapter) {
  const prev = state.chapters[chapter.order - 1];
  const next = state.chapters[chapter.order + 1];
  const link = (item, label) => item ? `<a href="#/chapter/${encodeURIComponent(item.slug)}"><small>${label}</small><strong>${escapeHTML(item.title)}</strong></a>` : "<span></span>";
  return `<nav class="lesson-nav" aria-label="前後章節">${link(prev, "上一章")}${link(next, "下一章")}</nav>`;
}

async function loadChapter(slug, anchor = "") {
  const chapter = state.chapters.find(c => c.slug === slug) || state.chapters[0];
  if (!chapter) return;
  state.current = chapter;
  const lesson = $("#lesson");
  lesson.setAttribute("aria-busy", "true");
  let sourceHTML;
  try {
    const response = await fetch(chapter.html_path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    sourceHTML = await response.text();
  } catch (error) {
    lesson.innerHTML = `<div class="lesson-inner"><h1>章節載入失敗</h1><p>${escapeHTML(String(error))}</p><p>請透過 HTTP 伺服器開啟網站，不要直接使用 file://。</p></div>`;
    return;
  }
  const done = state.completed.has(chapter.slug);
  lesson.innerHTML = `<article class="lesson-inner">
    <header>
      <p class="breadcrumb">章節 ${chapter.order + 1} / ${state.chapters.length}</p>
      <h1 class="lesson-title">${escapeHTML(chapter.title)}</h1>
      <p class="lesson-lead">本頁呈現經逐句校訂的繁中教學重編稿，並以獨立區塊加入互動檢核與近期研究。</p>
      <div class="lesson-toolbar">
        <span class="meta-pill">約 ${chapter.minutes} 分鐘</span>
        <span class="meta-pill">${chapter.word_count.toLocaleString("zh-TW")} 字詞單位</span>
        <span class="meta-pill">${chapter.headings.length} 個段落節點</span>
        <button class="complete-button ${done ? "done" : ""}" type="button">${done ? "已完成 ✓" : "標記為已完成"}</button>
      </div>
    </header>
    <section class="learning-objectives" aria-labelledby="objectives-title">
      <p class="panel-kicker">互動版補充</p>
      <h2 id="objectives-title" class="panel-title">學習目標</h2>
      <ol>${learningObjectives(chapter).map(x => `<li>${escapeHTML(x)}</li>`).join("")}</ol>
    </section>
    <section class="source-panel"><strong>來源標示：</strong>下方「經校訂教材」來自 <code>${escapeHTML(chapter.source)}</code>。對應來源主題為「${escapeHTML(chapter.source_sections.join("、"))}」。正文是教學重編，不是原書逐字轉錄。公式與程式碼維持原有記號。</section>
    <section class="prose" aria-label="經校訂教材"><p class="eyebrow">經校訂教材</p>${sourceHTML}</section>
    ${quizHTML(chapter)}
    ${updatesHTML(chapter)}
    <section class="reflection-panel"><p class="panel-kicker">遷移問題</p><h2 class="panel-title">離開本章前</h2><p class="reflection-prompt">請找出本章方法最可能失效的一個情境。接著指出你需要觀察哪一個量，才能辨認該失效。</p></section>
    <section class="source-panel"><strong>可追溯性：</strong>來源檔案 <code>${escapeHTML(chapter.source)}</code>。固定版本資訊位於 <a href="data/provenance.json" target="_blank">provenance.json</a>。</section>
    ${neighboringHTML(chapter)}
  </article>`;
  lesson.removeAttribute("aria-busy");
  document.title = `${chapter.title}｜李宏毅深度學習繁中互動版`;
  $$(".chapter-link").forEach(link => link.classList.toggle("active", link.dataset.slug === chapter.slug));
  setupChapterInteractions(chapter);
  renderTOC(chapter);
  $("#chapter-meta").innerHTML = `<p>來源：${escapeHTML(chapter.source)}</p><p>校訂：${escapeHTML(chapter.editorial_status)}</p><p>主題：${escapeHTML(chapter.topics.join("、") || "一般")}</p>`;
  $("#sidebar").classList.remove("open");
  if (anchor) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({block: "start"}));
  else window.scrollTo({top: 0, behavior: "auto"});
  if (window.MathJax?.typesetPromise) window.MathJax.typesetPromise([lesson]).catch(() => {});
}

function setupChapterInteractions(chapter) {
  const button = $(".complete-button");
  button?.addEventListener("click", () => {
    if (state.completed.has(chapter.slug)) state.completed.delete(chapter.slug);
    else state.completed.add(chapter.slug);
    button.classList.toggle("done", state.completed.has(chapter.slug));
    button.textContent = state.completed.has(chapter.slug) ? "已完成 ✓" : "標記為已完成";
    saveProgress();
  });

  const options = $$(".quiz-option");
  const submit = $(".quiz-submit");
  options.forEach(option => option.addEventListener("change", () => { submit.disabled = false; }));
  submit?.addEventListener("click", () => {
    const selected = $("input:checked", $(".quiz-options"));
    if (!selected) return;
    const index = Number(selected.value);
    options.forEach((option, i) => {
      option.classList.toggle("correct", i === chapter.quiz.answer);
      option.classList.toggle("incorrect", i === index && i !== chapter.quiz.answer);
      $("input", option).disabled = true;
    });
    $(".quiz-status").textContent = index === chapter.quiz.answer ? "答對了" : "再檢查核心假設";
    $(".quiz-feedback").classList.add("show");
    submit.disabled = true;
  });

  $$("pre", $(".prose")).forEach(pre => {
    const wrapper = document.createElement("div");
    wrapper.className = "code-wrap";
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "copy-code";
    copy.textContent = "複製";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pre.innerText);
        copy.textContent = "已複製";
        setTimeout(() => copy.textContent = "複製", 1200);
      } catch { showToast("瀏覽器未允許剪貼簿權限"); }
    });
    wrapper.appendChild(copy);
  });

  $$("a[href^='#']", $(".prose")).forEach(link => {
    if (link.getAttribute("href").startsWith("#/")) return;
    link.addEventListener("click", event => {
      const id = link.getAttribute("href").slice(1);
      if (!id) return;
      event.preventDefault();
      history.replaceState(null, "", `#/chapter/${encodeURIComponent(chapter.slug)}#${id}`);
      document.getElementById(id)?.scrollIntoView({block: "start"});
    });
  });
  applyGlossary($(".prose"));
}

function applyGlossary(root) {
  const terms = [...state.glossary].sort((a, b) => b.term.length - a.term.length);
  const used = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement.closest("code, pre, a, button, script, style, h1, h2, h3, h4")) return NodeFilter.FILTER_REJECT;
      return terms.some(item => !used.has(item.term) && node.nodeValue.includes(item.term)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.slice(0, 45).forEach(node => {
    let text = node.nodeValue;
    const fragment = document.createDocumentFragment();
    while (text) {
      const matches = terms
        .filter(item => !used.has(item.term))
        .map(item => ({item, index: text.indexOf(item.term)}))
        .filter(x => x.index >= 0)
        .sort((a, b) => a.index - b.index || b.item.term.length - a.item.term.length);
      if (!matches.length) { fragment.append(text); break; }
      const {item, index} = matches[0];
      if (index) fragment.append(text.slice(0, index));
      const button = document.createElement("button");
      button.type = "button";
      button.className = "glossary-term";
      button.textContent = item.term;
      button.dataset.en = item.en;
      button.dataset.definition = item.definition;
      button.setAttribute("aria-label", `${item.term}。${item.en}。${item.definition}`);
      bindGlossaryTooltip(button);
      fragment.append(button);
      used.add(item.term);
      text = text.slice(index + item.term.length);
    }
    node.replaceWith(fragment);
  });
}

function bindGlossaryTooltip(button) {
  let tooltip = $(".glossary-tooltip");
  if (!tooltip) {
    tooltip = document.createElement("div");
    tooltip.className = "glossary-tooltip";
    document.body.appendChild(tooltip);
  }
  const show = () => {
    tooltip.innerHTML = `<strong>${escapeHTML(button.textContent)}</strong><span>${escapeHTML(button.dataset.en)}</span><div>${escapeHTML(button.dataset.definition)}</div>`;
    tooltip.classList.add("show");
    const r = button.getBoundingClientRect();
    const tr = tooltip.getBoundingClientRect();
    let left = Math.min(window.innerWidth - tr.width - 12, Math.max(12, r.left));
    let top = r.bottom + 8;
    if (top + tr.height > window.innerHeight - 12) top = r.top - tr.height - 8;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  };
  const hide = () => tooltip.classList.remove("show");
  button.addEventListener("mouseenter", show);
  button.addEventListener("focus", show);
  button.addEventListener("mouseleave", hide);
  button.addEventListener("blur", hide);
}

function renderTOC(chapter) {
  const toc = $("#toc");
  const headings = chapter.headings.filter(h => h.id && h.level >= 2 && h.level <= 4);
  toc.innerHTML = headings.length ? headings.map(h => `<a href="#/chapter/${encodeURIComponent(chapter.slug)}#${encodeURIComponent(h.id)}" data-id="${escapeHTML(h.id)}" data-level="${h.level}">${escapeHTML(h.text)}</a>`).join("") : `<span class="update-note">本章沒有可用的小節標題。</span>`;
  $$("a", toc).forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    const id = link.dataset.id;
    history.replaceState(null, "", `#/chapter/${encodeURIComponent(chapter.slug)}#${id}`);
    document.getElementById(id)?.scrollIntoView({block: "start"});
  }));
  setupHeadingObserver();
}

function setupHeadingObserver() {
  if (state.headingObserver) state.headingObserver.disconnect();
  const headings = $$(".prose h2[id], .prose h3[id], .prose h4[id]");
  state.headingObserver = new IntersectionObserver(entries => {
    const visible = entries.filter(e => e.isIntersecting).sort((a,b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!visible) return;
    $$("#toc a").forEach(a => a.classList.toggle("active", a.dataset.id === visible.target.id));
  }, {rootMargin: "-90px 0px -68% 0px", threshold: 0});
  headings.forEach(h => state.headingObserver.observe(h));
}

function normalize(value) {
  return value.toLocaleLowerCase("zh-TW").normalize("NFKC").replace(/\s+/g, " ").trim();
}

function highlight(value, query) {
  if (!query) return escapeHTML(value);
  const pattern = new RegExp(escapeRegExp(query), "ig");
  return escapeHTML(value).replace(pattern, match => `<mark>${match}</mark>`);
}

function search(query) {
  const q = normalize(query);
  const results = $("#search-results");
  if (!q) {
    results.innerHTML = `<div class="search-empty">可搜尋章名、段落、術語與教材內文。按 <kbd>Esc</kbd> 關閉。</div>`;
    return;
  }
  const ranked = state.chapters.map(chapter => {
    const title = normalize(chapter.title);
    const headings = normalize(chapter.headings.map(h => h.text).join(" "));
    const text = normalize(chapter.text);
    let score = 0;
    if (title.includes(q)) score += 30;
    if (headings.includes(q)) score += 12;
    const matches = text.split(q).length - 1;
    score += Math.min(matches, 12);
    const pos = text.indexOf(q);
    const snippet = pos >= 0 ? chapter.text.slice(Math.max(0, pos - 55), pos + q.length + 105) : chapter.text.slice(0, 150);
    return {chapter, score, snippet};
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score).slice(0, 20);
  results.innerHTML = ranked.length ? ranked.map(({chapter, snippet}) => `<a class="search-result" href="#/chapter/${encodeURIComponent(chapter.slug)}"><strong>${highlight(chapter.title, query)}</strong><span>${highlight(snippet, query)}…</span></a>`).join("") : `<div class="search-empty">找不到「${escapeHTML(query)}」。可改用英文術語或較短關鍵字。</div>`;
  $$(".search-result", results).forEach(link => link.addEventListener("click", () => $("#search-dialog").close()));
}

function setupGlobalUI() {
  $("#menu-toggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  document.addEventListener("click", event => {
    if (innerWidth <= 780 && $("#sidebar").classList.contains("open") && !event.target.closest("#sidebar, #menu-toggle")) $("#sidebar").classList.remove("open");
  });

  const dialog = $("#search-dialog");
  const input = $("#search-input");
  const openSearch = () => { dialog.showModal(); setTimeout(() => input.focus(), 0); search(input.value); };
  $("#search-toggle").addEventListener("click", openSearch);
  input.addEventListener("input", () => search(input.value));
  document.addEventListener("keydown", event => {
    if ((event.key === "/" && !event.target.matches("input, textarea")) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
      event.preventDefault(); openSearch();
    }
  });

  const storedTheme = localStorage.getItem("leedl-theme");
  if (storedTheme) document.documentElement.dataset.theme = storedTheme;
  else if (matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.dataset.theme = "dark";
  $("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("leedl-theme", next);
  });

  const sizes = ["1rem", "1.1rem", "1.2rem"];
  let sizeIndex = Number(localStorage.getItem("leedl-font-index") || 0) % sizes.length;
  document.documentElement.style.setProperty("--reading-size", sizes[sizeIndex]);
  $("#font-toggle").addEventListener("click", () => {
    sizeIndex = (sizeIndex + 1) % sizes.length;
    document.documentElement.style.setProperty("--reading-size", sizes[sizeIndex]);
    localStorage.setItem("leedl-font-index", sizeIndex);
    showToast(`教材字級 ${Math.round(parseFloat(sizes[sizeIndex]) * 100)}%`);
  });

  $("#reset-progress").addEventListener("click", () => {
    if (!confirm("要清除這個瀏覽器中的全部學習進度嗎？")) return;
    state.completed.clear(); saveProgress();
    if (state.current) loadChapter(state.current.slug);
  });

  window.addEventListener("hashchange", () => {
    const route = parseRoute();
    loadChapter(route.slug, route.anchor);
  });
}

async function init() {
  try {
    const [chapters, glossary, provenance] = await Promise.all([
      fetch("data/chapters.json").then(r => { if (!r.ok) throw new Error("chapters.json"); return r.json(); }),
      fetch("data/glossary.json").then(r => r.json()),
      fetch("data/provenance.json").then(r => r.json()),
    ]);
    state.chapters = chapters;
    state.glossary = glossary;
    state.provenance = provenance;
    renderNavigation();
    setupGlobalUI();
    if (!location.hash) location.replace(`#/chapter/${encodeURIComponent(chapters[0].slug)}`);
    else {
      const route = parseRoute();
      await loadChapter(route.slug, route.anchor);
    }
  } catch (error) {
    $("#lesson").innerHTML = `<div class="lesson-inner"><h1>網站資料載入失敗</h1><p>${escapeHTML(String(error))}</p><p>請先執行建置指令，再透過本機 HTTP 伺服器或 GitHub Pages 開啟。</p></div>`;
  }
}

init();
