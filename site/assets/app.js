// Local settings are optional. A blocked or malformed entry must not prevent reading.
function readSetting(key) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function readJSON(key) {
  try { return JSON.parse(readSetting(key)); }
  catch { return null; }
}

function writeSetting(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch { return false; }
}

const savedProgress = readJSON("leedl-progress-v1");
const quizKey = slug => `leedl-quiz-v1:${slug}`;
const lastChapterKey = "leedl-last-chapter-v1";

const state = {
  chapters: [],
  glossary: [],
  provenance: null,
  current: null,
  completed: new Set(Array.isArray(savedProgress) ? savedProgress : []),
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
  if (!writeSetting("leedl-progress-v1", JSON.stringify([...state.completed]))) {
    showToast("瀏覽器無法儲存進度，這次的變更只在本頁有效。");
  }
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
  const saved = readSetting(lastChapterKey);
  const fallback = state.chapters.find(c => c.slug === saved)?.slug || state.chapters[0]?.slug;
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
  const evidenceBadges = [ref.publication_status, ref.evidence_tier]
    .filter(Boolean)
    .map(value => `<span class="ref-badge ref-status">${escapeHTML(value)}</span>`)
    .join("");
  const checked = ref.last_checked ? `<p class="reference-checked">最後人工複核：${escapeHTML(ref.last_checked)}</p>` : "";
  return `<article class="reference-card">
    <div class="reference-meta">
      <span class="ref-badge">${escapeHTML(ref.level)}</span>
      <span class="ref-badge">${ref.year}</span>
      ${evidenceBadges}
      <span class="ref-badge ${validated ? "ref-verified" : ""}">${validated ? "建置時已核對原始頁" : "原始論文策展。請複核版本"}</span>
    </div>
    <h4><a href="${escapeHTML(ref.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(title)}</a></h4>
    <p>${escapeHTML(ref.note)}</p>
    ${checked}
  </article>`;
}

function quizHTML(chapter) {
  const q = chapter.quiz;
  // The build escapes prose before inserting MathML. Support older chapter files too.
  const view = q.rendered || {
    question: escapeHTML(q.question), options: q.options.map(escapeHTML), explanation: escapeHTML(q.explanation)
  };
  return `<section id="quiz" tabindex="-1" class="quiz-panel" aria-labelledby="quiz-title">
    <p class="panel-kicker">互動版補充</p>
    <h2 id="quiz-title" class="panel-title">觀念檢核</h2>
    <p id="quiz-question" class="quiz-question">${view.question}${q.reading
      ? `<span class="quiz-reading">${escapeHTML(q.reading)}</span>` : ""}</p>
    <div class="quiz-options" role="radiogroup" aria-label="答案選項" aria-describedby="quiz-question">
      ${view.options.map((option, index) => `<label class="quiz-option"><input type="radio" name="quiz-${escapeHTML(chapter.slug)}" value="${index}"><span>${option}</span></label>`).join("")}
    </div>
    <div class="quiz-actions">
      <button class="primary-button quiz-submit" type="button" disabled>檢查答案</button>
      <button class="primary-button quiz-retry" type="button" hidden>重新作答</button>
      <span class="quiz-status" role="status"></span>
    </div>
    <p class="quiz-feedback">${view.explanation}</p>
    <p class="quiz-note">作答結果會儲存在這個瀏覽器。章節進度請另按「標記為已完成」。</p>
  </section>`;
}

function labShell(type, title, intro, body) {
  return `<section class="lab-panel" data-lab="${type}" aria-labelledby="lab-title-${type}">
    <div class="lab-heading">
      <div><p class="panel-kicker">互動視覺化</p><h2 id="lab-title-${type}" class="panel-title">${title}</h2></div>
      <span class="lab-badge" aria-hidden="true">LIVE</span>
    </div>
    <p class="lab-intro">${intro}</p>
    ${body}
  </section>`;
}

function regressionLabHTML() {
  return labShell("regression", "用拉桿擬合一條直線", "調整權重 w 和偏置 b，觀察預測線、殘差與均方誤差如何同步改變。先猜哪一組參數會最好，再動手驗證。", `
    <div class="live-formula" aria-label="目前選取資料點的線性模型計算">
      <span>ŷ</span><span>=</span><span id="regression-formula-w" class="formula-term">0.5</span><span>×</span><span id="regression-formula-x" class="formula-term formula-input">0</span><span>+</span><span id="regression-formula-b" class="formula-term">0.0</span><span>=</span><strong id="regression-formula-result">0.0</strong>
    </div>
    <p id="regression-point-note" class="formula-explanation" aria-live="polite">目前查看 x = 0 的資料點；點圖上的資料點可代入另一筆數值。</p>
    <div class="lab-layout">
      <div class="lab-controls">
        <label class="range-control" for="regression-weight"><span>權重 w</span><output id="regression-weight-value">0.5</output></label>
        <input id="regression-weight" type="range" min="-1" max="3" value="0.5" step="0.1">
        <label class="range-control" for="regression-bias"><span>偏置 b</span><output id="regression-bias-value">0.0</output></label>
        <input id="regression-bias" type="range" min="-2" max="3" value="0" step="0.1">
        <button class="lab-reset" type="button">重設參數</button>
        <div class="lab-metric" aria-live="polite"><span>均方誤差 MSE</span><strong id="regression-mse">5.50</strong><small id="regression-hint">試著讓誤差接近 0</small></div>
      </div>
      <div class="lab-canvas">
        <svg id="regression-chart" viewBox="0 0 640 360" role="img" aria-label="資料點、回歸直線與殘差圖">
          <desc id="regression-chart-description">五個資料點、目前預測直線，以及每個點到直線的殘差。</desc>
          <g class="chart-grid"><line x1="48" y1="42" x2="48" y2="318"></line><line x1="48" y1="318" x2="610" y2="318"></line><line x1="48" y1="180" x2="610" y2="180"></line><line x1="329" y1="42" x2="329" y2="318"></line></g>
          <g id="regression-residuals" class="residuals"></g>
          <line id="regression-line" class="prediction-line"></line>
          <g id="regression-points" class="data-points"></g>
          <text x="600" y="341" class="axis-label">x</text><text x="27" y="51" class="axis-label">y</text>
        </svg>
      </div>
    </div>`);
}

function attentionLabHTML() {
  return labShell("attention", "解剖注意力權重", "選擇一個查詢詞元，再調整 softmax 溫度。先預測溫度降低時熱圖會如何變化，再觀察權重與分布熵。", `
    <div class="attention-toolbar">
      <fieldset><legend>查詢詞元</legend><div id="attention-query" class="segmented"></div></fieldset>
      <div class="attention-temperature">
        <label class="range-control" for="attention-temp"><span>softmax 溫度</span><output id="attention-temp-value">1.0</output></label>
        <input id="attention-temp" type="range" min="0.4" max="2.5" value="1" step="0.1">
        <button class="lab-reset" type="button">回復基準</button>
      </div>
    </div>
    <div class="live-formula attention-formula" aria-label="目前注意力權重的數值計算">
      <span>score / T</span><span>=</span><span id="attention-scaled-score" class="formula-term">3.00</span><span>→ softmax →</span><strong id="attention-probability">70%</strong>
    </div>
    <p id="attention-formula-note" class="formula-explanation" aria-live="polite">「學習」對「學習」的分數最高，因此取得最大的混合比例。</p>
    <div class="attention-stage">
      <div class="attention-table-wrap"><table id="attention-map" class="attention-map"><caption class="sr-only">查詢詞元對鍵詞元的注意力權重</caption></table></div>
      <div class="lab-metric" aria-live="polite"><span>目前查詢最關注</span><strong id="attention-focus">學習</strong><small id="attention-entropy">分布熵 0.00</small></div>
    </div>`);
}

function diffusionLabHTML() {
  return labShell("diffusion", "拖動擴散時間軸", "從乾淨訊號開始，逐步混入固定雜訊。先預測何時還能辨認資料結構，再拖動時間步並比較訊號雜訊比。", `
    <div class="diffusion-controls">
      <label class="range-control" for="diffusion-step"><span>時間步 t</span><output id="diffusion-step-value">0 / 100</output></label>
      <input id="diffusion-step" type="range" min="0" max="100" value="0" step="1">
      <button class="lab-reset" type="button">回到乾淨訊號</button>
    </div>
    <div class="live-formula diffusion-formula" aria-label="擴散前向過程的數值分解">
      <span>x<sub>t</sub></span><span>=</span><span id="diffusion-signal-coefficient" class="formula-term formula-signal">1.00</span><span>× x<sub>0</sub></span><span>+</span><span id="diffusion-noise-coefficient" class="formula-term formula-noise">0.00</span><span>× ε</span>
    </div>
    <div class="coefficient-balance" aria-hidden="true"><span id="diffusion-signal-share"></span><span id="diffusion-noise-share"></span></div>
    <p id="diffusion-formula-note" class="formula-explanation" aria-live="polite">此時資料完全來自乾淨訊號。</p>
    <div class="lab-canvas diffusion-canvas">
      <svg id="diffusion-chart" viewBox="0 0 640 300" role="img" aria-label="乾淨訊號與加噪訊號曲線">
        <desc id="diffusion-chart-description">乾淨訊號與目前時間步加噪訊號的比較。</desc>
        <line class="signal-axis" x1="30" y1="150" x2="610" y2="150"></line>
        <polyline id="clean-signal" class="clean-signal" points=""></polyline>
        <polyline id="noisy-signal" class="noisy-signal" points=""></polyline>
      </svg>
      <div class="signal-legend"><span><i class="legend-clean"></i>乾淨訊號</span><span><i class="legend-noisy"></i>目前 x<sub>t</sub></span><strong id="diffusion-snr">SNR ∞</strong></div>
    </div>`);
}

function softmaxLabHTML() {
  return labShell("softmax", "把 logit 變成機率與損失", "固定正確答案為 A，調整三個 logit。先預測哪一類會取得最高機率，再觀察 softmax 分母與交叉熵如何一起改變。", `
    <div class="live-formula" aria-label="softmax 與交叉熵的即時計算">
      <span>p(A)</span><span>=</span><span>e<sup id="softmax-exp-a">2.0</sup></span><span>/</span><span id="softmax-denominator" class="formula-term">10.11</span><span>=</span><strong id="softmax-prob-a">66.5%</strong><span>；−log p(A) =</span><strong id="softmax-loss">0.41</strong>
    </div>
    <div class="lab-layout">
      <div class="lab-controls softmax-controls">
        ${["a", "b", "c"].map((key, index) => `<label class="range-control" for="softmax-${key}"><span>logit ${key.toUpperCase()}</span><output id="softmax-${key}-value">${2 - index}.0</output></label><input id="softmax-${key}" type="range" min="-3" max="4" value="${2 - index}" step="0.1">`).join("")}
        <button class="lab-reset" type="button">回復基準</button>
      </div>
      <div class="probability-stage">
        <div id="softmax-bars" class="probability-bars" aria-label="三個類別的 softmax 機率"></div>
        <div class="lab-metric" aria-live="polite"><span>模型目前預測</span><strong id="softmax-prediction">A</strong><small id="softmax-note">正確類別 A 的機率越高，交叉熵越低。</small></div>
      </div>
    </div>`);
}

function convolutionLabHTML() {
  return labShell("convolution", "逐格展開卷積公式", "選擇卷積核，再點輸入像素或輸出位置。被框住的局部視窗、逐項乘法與輸出特徵圖會使用同一組數值同步更新。", `
    <div class="live-formula convolution-formula" aria-label="目前卷積視窗的逐項乘加">
      <span>y<sub>i,j</sub></span><span>=</span><strong id="convolution-equation">1×1 + 1×−1 + 1×1 + 1×−1 = 0</strong>
    </div>
    <div class="convolution-layout">
      <div class="convolution-controls">
        <fieldset><legend>卷積核</legend><div id="convolution-presets" class="segmented">
          <button type="button" class="active" data-preset="edge">垂直邊緣</button><button type="button" data-preset="blur">平均</button><button type="button" data-preset="diagonal">對角</button>
        </div></fieldset>
        <p class="formula-explanation">點輸入格可在 0 與 1 之間切換；點輸出格可移動感受野。</p>
        <div class="matrix-pair">
          <div><strong>輸入 x</strong><div id="convolution-input" class="matrix-grid matrix-4" aria-label="可編輯的四乘四輸入"></div></div>
          <div><strong>卷積核 K</strong><div id="convolution-kernel" class="matrix-grid matrix-2" aria-label="二乘二卷積核"></div></div>
        </div>
        <button class="lab-reset" type="button">重設影像</button>
      </div>
      <div class="convolution-output-panel">
        <strong>輸出特徵圖 y</strong>
        <div id="convolution-output" class="matrix-grid matrix-3" aria-label="三乘三輸出特徵圖"></div>
        <div class="lab-metric" aria-live="polite"><span>目前輸出 y<sub id="convolution-position">0,0</sub></span><strong id="convolution-value">0.00</strong><small id="convolution-note">邊緣核比較視窗左右兩側。</small></div>
      </div>
    </div>`);
}

function returnLabHTML() {
  return labShell("return", "看見折扣回報的每一項", "同一串獎勵在不同折扣因子下會得到不同回報。先選獎勵型態，再調整 γ，觀察遠期獎勵如何被逐項縮小。", `
    <div class="return-toolbar">
      <fieldset><legend>獎勵序列</legend><div id="return-presets" class="segmented">
        <button type="button" data-preset="immediate">立即獎勵</button><button type="button" class="active" data-preset="delayed">延遲獎勵</button><button type="button" data-preset="steady">持續獎勵</button>
      </div></fieldset>
      <div class="attention-temperature">
        <label class="range-control" for="return-gamma"><span>折扣因子 γ</span><output id="return-gamma-value">0.90</output></label>
        <input id="return-gamma" type="range" min="0" max="1" value="0.9" step="0.05">
        <button class="lab-reset" type="button">回復基準</button>
      </div>
    </div>
    <div class="live-formula return-formula" aria-label="折扣回報的數值展開"><span>G<sub>0</sub></span><span>=</span><strong id="return-equation">0 + 0.90×0 + 0.81×0 + 0.73×0 + 0.66×5</strong><span>=</span><strong id="return-total">3.28</strong></div>
    <div id="return-terms" class="return-terms" aria-label="各時間步對總回報的貢獻"></div>
    <p id="return-note" class="formula-explanation" aria-live="polite">γ 越接近 1，較晚出現的獎勵保留得越多。</p>`);
}

function interactiveHTML(chapter) {
  const renderers = {
    regression: regressionLabHTML,
    softmax: softmaxLabHTML,
    convolution: convolutionLabHTML,
    attention: attentionLabHTML,
    diffusion: diffusionLabHTML,
    return: returnLabHTML,
  };
  return renderers[chapter.interaction?.kind]?.() || "";
}

function mountInteractiveLab(chapter) {
  const source = interactiveHTML(chapter);
  if (!source) return;
  const template = document.createElement("template");
  template.innerHTML = source.trim();
  const lab = template.content.firstElementChild;
  const formulas = $$(".math-display", $(".prose"));
  const target = formulas[chapter.interaction?.formula_index ?? 0];
  if (target) target.insertAdjacentElement("afterend", lab);
  else $(".prose").insertAdjacentElement("afterbegin", lab);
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
  const requestId = (state.loadRequestId || 0) + 1;
  state.loadRequestId = requestId;
  state.current = chapter;
  const lesson = $("#lesson");
  lesson.setAttribute("aria-busy", "true");
  let sourceHTML;
  try {
    const response = await fetch(chapter.html_path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    sourceHTML = await response.text();
  } catch (error) {
    if (requestId !== state.loadRequestId) return;
    lesson.innerHTML = `<div class="lesson-inner"><h1>章節載入失敗</h1><p>${escapeHTML(String(error))}</p><p>請透過 HTTP 伺服器開啟網站，不要直接使用 file://。</p></div>`;
    lesson.removeAttribute("aria-busy");
    return;
  }
  if (requestId !== state.loadRequestId) return;
  writeSetting(lastChapterKey, chapter.slug);
  const done = state.completed.has(chapter.slug);
  lesson.innerHTML = `<article class="lesson-inner">
    <header class="lesson-hero">
      <div class="hero-copy">
        <p class="breadcrumb">章節 ${chapter.order + 1} / ${state.chapters.length}</p>
        <h1 class="lesson-title">${escapeHTML(chapter.title)}</h1>
        <p class="lesson-lead">從問題出發，通過可操作實驗、觀念檢核與原始論文，把方法的來由與限制串成一條路徑。</p>
        <div class="topic-chips">${chapter.topics.slice(0, 4).map(topic => `<span>${escapeHTML(topic)}</span>`).join("")}</div>
        <div class="lesson-toolbar">
          <span class="meta-pill">約 ${chapter.minutes} 分鐘</span>
          <span class="meta-pill">${chapter.word_count.toLocaleString("zh-TW")} 字詞單位</span>
          <span class="meta-pill">${chapter.headings.length} 個段落節點</span>
          <a class="quiz-jump" href="#/chapter/${encodeURIComponent(chapter.slug)}#quiz">前往觀念檢核</a>
          <button class="complete-button ${done ? "done" : ""}" type="button">${done ? "已完成 ✓" : "標記為已完成"}</button>
        </div>
      </div>
      <div class="hero-visual" aria-hidden="true"><span class="hero-index">${String(chapter.order + 1).padStart(2, "0")}</span><i></i><i></i><i></i></div>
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
  mountInteractiveLab(chapter);
  setupChapterInteractions(chapter);
  renderTOC(chapter);
  $("#chapter-meta").innerHTML = `<p>來源：${escapeHTML(chapter.source)}</p><p>校訂：${escapeHTML(chapter.editorial_status)}</p><p>主題：${escapeHTML(chapter.topics.join("、") || "一般")}</p>`;
  $("#sidebar").classList.remove("open");
  if (anchor) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({block: "start"}));
  else window.scrollTo({top: 0, behavior: "auto"});
  updateReadingProgress();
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

  function showQuiz() {
    $("#quiz").focus({preventScroll: true});
    $("#quiz").scrollIntoView({block: "start"});
  }

  $(".quiz-jump").addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.replaceState(null, "", event.currentTarget.hash);
    showQuiz();
  });

  // Link only an unambiguous paragraph in the source, excluding injected lab text.
  const hint = chapter.quiz.review_hint;
  const passages = hint ? $$(".prose p").filter(p =>
    !p.closest(".lab-panel") && p.textContent.includes(hint)
  ) : [];
  if (passages.length === 1) {
    const passage = passages[0];
    const review = document.createElement("button");
    review.type = "button";
    review.className = "quiz-review";
    review.textContent = "回看相關段落";
    $(".quiz-status").before(review);
    const back = document.createElement("button");
    back.type = "button";
    back.className = "quiz-return";
    back.textContent = "回到觀念檢核";
    review.addEventListener("click", () => {
      passage.classList.add("quiz-passage");
      passage.tabIndex = -1;
      passage.after(back);
      passage.focus({preventScroll: true});
      passage.scrollIntoView({block: "center"});
    });
    back.addEventListener("click", () => {
      back.remove();
      passage.classList.remove("quiz-passage");
      passage.removeAttribute("tabindex");
      showQuiz();
    });
  }

  const options = $$(".quiz-option");
  const submit = $(".quiz-submit");
  const retry = $(".quiz-retry");
  const note = $(".quiz-note");
  const defaultNote = note.textContent;
  const key = quizKey(chapter.slug);
  const {answer, revision} = chapter.quiz;
  const showResult = index => {
    options.forEach((option, i) => {
      const input = $("input", option);
      input.checked = i === index;
      input.disabled = true;
      option.classList.toggle("correct", i === answer);
      option.classList.toggle("incorrect", i === index && i !== answer);
    });
    $(".quiz-status").textContent = index === answer ? "答對了" : `再想一想。正確答案是第 ${answer + 1} 項。`;
    $(".quiz-feedback").classList.add("show");
    submit.hidden = true;
    retry.hidden = false;
    $(".quiz-jump").textContent = "回顧作答結果";
  };
  const saved = readJSON(key);
  if (revision && saved?.revision === revision && Number.isInteger(saved.index) && options[saved.index]) {
    showResult(saved.index);
  }
  options.forEach(option => option.addEventListener("change", () => { submit.disabled = false; }));
  submit.addEventListener("click", () => {
    const selected = $("input:checked", $(".quiz-options"));
    if (!selected) return;
    const index = Number(selected.value);
    showResult(index);
    if (!revision || !writeSetting(key, JSON.stringify({revision, index}))) {
      note.textContent = "這個瀏覽器無法儲存本次作答。請在離開前讀完解析。";
    }
    retry.focus({preventScroll: true});
  });
  retry.addEventListener("click", () => {
    options.forEach(option => {
      const input = $("input", option);
      input.disabled = false;
      input.checked = false;
      option.classList.remove("correct", "incorrect");
    });
    $(".quiz-feedback").classList.remove("show");
    $(".quiz-status").textContent = "";
    $(".quiz-jump").textContent = "前往觀念檢核";
    note.textContent = writeSetting(key, null) ? defaultNote : "無法清除已儲存的作答。";
    retry.hidden = true;
    submit.hidden = false;
    submit.disabled = true;
    $("input", options[0]).focus();
  });

  $$("pre", $(".prose")).filter(pre => !pre.closest(".math-source")).forEach(pre => {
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
  setupInteractiveLab();
  setupFormulaExplorers($(".prose"));
  applyGlossary($(".prose"));
}

function setupInteractiveLab() {
  const setup = {
    regression: setupRegressionLab,
    softmax: setupSoftmaxLab,
    convolution: setupConvolutionLab,
    attention: setupAttentionLab,
    diffusion: setupDiffusionLab,
    return: setupReturnLab,
  };
  $$("[data-lab]").forEach(lab => setup[lab.dataset.lab]?.(lab));
}

function setupRegressionLab(root) {
  const points = [[-2, -3], [-1, -1], [0, 1], [1, 3], [2, 5]];
  let selected = 2;
  const weight = $("#regression-weight", root);
  const bias = $("#regression-bias", root);
  const x = value => 48 + ((value + 3) / 6) * 562;
  const y = value => 318 - ((value + 6) / 14) * 276;
  $("#regression-points", root).innerHTML = points.map(([px, py], index) => `<g role="button" tabindex="0" data-index="${index}" aria-label="選取資料點 x ${px}，y ${py}"><circle class="point-hit" cx="${x(px)}" cy="${y(py)}" r="16"></circle><circle class="point-dot" cx="${x(px)}" cy="${y(py)}" r="7"></circle></g>`).join("");

  const update = () => {
    const w = Number(weight.value);
    const b = Number(bias.value);
    $("#regression-weight-value", root).textContent = w.toFixed(1);
    $("#regression-bias-value", root).textContent = b.toFixed(1);
    const line = $("#regression-line", root);
    line.setAttribute("x1", x(-3));
    line.setAttribute("y1", y(w * -3 + b));
    line.setAttribute("x2", x(3));
    line.setAttribute("y2", y(w * 3 + b));
    $("#regression-residuals", root).innerHTML = points.map(([px, py]) =>
      `<line x1="${x(px)}" y1="${y(py)}" x2="${x(px)}" y2="${y(w * px + b)}"></line>`
    ).join("");
    const mse = points.reduce((sum, [px, py]) => sum + (py - (w * px + b)) ** 2, 0) / points.length;
    const [selectedX, selectedY] = points[selected];
    const selectedPrediction = w * selectedX + b;
    $("#regression-formula-w", root).textContent = w.toFixed(1);
    $("#regression-formula-x", root).textContent = selectedX.toFixed(0);
    $("#regression-formula-b", root).textContent = b.toFixed(1);
    $("#regression-formula-result", root).textContent = selectedPrediction.toFixed(1);
    $("#regression-point-note", root).textContent = `x = ${selectedX} 時，目標 y = ${selectedY}、預測 ŷ = ${selectedPrediction.toFixed(1)}，平方誤差為 ${((selectedPrediction - selectedY) ** 2).toFixed(2)}。`;
    $$("#regression-points g", root).forEach((point, index) => point.classList.toggle("selected", index === selected));
    $("#regression-mse", root).textContent = mse.toFixed(2);
    $("#regression-hint", root).textContent = mse < 0.01 ? "完美擬合：w = 2，b = 1" : mse < 0.5 ? "很接近了，繼續微調" : "試著讓橙色殘差變短";
    root.classList.toggle("lab-solved", mse < 0.01);
    $("#regression-chart-description", root).textContent = `目前直線為 y 等於 ${w.toFixed(1)} x 加 ${b.toFixed(1)}，五點均方誤差 ${mse.toFixed(2)}。`;
  };
  $$("#regression-points g", root).forEach(point => {
    const select = () => { selected = Number(point.dataset.index); update(); };
    point.addEventListener("click", select);
    point.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(); }
    });
  });
  [weight, bias].forEach(input => input.addEventListener("input", update));
  $(".lab-reset", root).addEventListener("click", () => { weight.value = "0.5"; bias.value = "0"; update(); });
  update();
}

function softmax(values, temperature) {
  const scaled = values.map(value => value / temperature);
  const ceiling = Math.max(...scaled);
  const exps = scaled.map(value => Math.exp(value - ceiling));
  const total = exps.reduce((sum, value) => sum + value, 0);
  return exps.map(value => value / total);
}

function setupSoftmaxLab(root) {
  const labels = ["A", "B", "C"];
  const inputs = ["a", "b", "c"].map(key => $("#softmax-" + key, root));
  const bars = $("#softmax-bars", root);
  bars.innerHTML = labels.map((label, index) => `<div class="probability-row"><strong>${label}${index === 0 ? '<small>正確</small>' : ''}</strong><span class="probability-track"><i data-bar="${index}"></i></span><output data-probability="${index}">0%</output></div>`).join("");

  const update = () => {
    const logits = inputs.map(input => Number(input.value));
    const probabilities = softmax(logits, 1);
    const denominator = logits.reduce((sum, value) => sum + Math.exp(value), 0);
    inputs.forEach((input, index) => {
      $("#softmax-" + ["a", "b", "c"][index] + "-value", root).textContent = logits[index].toFixed(1);
      $(`[data-bar="${index}"]`, root).style.width = `${(probabilities[index] * 100).toFixed(1)}%`;
      $(`[data-probability="${index}"]`, root).textContent = `${(probabilities[index] * 100).toFixed(1)}%`;
    });
    const prediction = probabilities.indexOf(Math.max(...probabilities));
    const loss = -Math.log(probabilities[0]);
    $("#softmax-exp-a", root).textContent = logits[0].toFixed(1);
    $("#softmax-denominator", root).textContent = denominator.toFixed(2);
    $("#softmax-prob-a", root).textContent = `${(probabilities[0] * 100).toFixed(1)}%`;
    $("#softmax-loss", root).textContent = loss.toFixed(2);
    $("#softmax-prediction", root).textContent = labels[prediction];
    $("#softmax-note", root).textContent = prediction === 0
      ? `答對，但信心仍會影響 loss；A 與最強對手相差 ${(logits[0] - Math.max(logits[1], logits[2])).toFixed(1)} logit。`
      : `目前自信地選錯 ${labels[prediction]}；A 的機率越接近 0，−log p(A) 上升得越快。`;
    root.classList.toggle("lab-solved", prediction === 0 && probabilities[0] > 0.8);
  };
  inputs.forEach(input => input.addEventListener("input", update));
  $(".lab-reset", root).addEventListener("click", () => {
    inputs.forEach((input, index) => { input.value = String(2 - index); });
    update();
  });
  update();
}

function setupConvolutionLab(root) {
  const initial = [1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1];
  const kernels = {
    edge: {values: [1, -1, 1, -1], note: "邊緣核比較視窗左右兩側；正負值差越大，垂直邊界越明顯。"},
    blur: {values: [0.25, 0.25, 0.25, 0.25], note: "平均核把局部四格平均，會平滑快速變化。"},
    diagonal: {values: [1, 0, 0, 1], note: "對角核只累加左上與右下，忽略另外兩格。"},
  };
  let values = [...initial];
  let preset = "edge";
  let selectedRow = 0;
  let selectedCol = 0;

  const calculate = () => Array.from({length: 3}, (_, row) => Array.from({length: 3}, (_, col) => {
    const patch = [values[row * 4 + col], values[row * 4 + col + 1], values[(row + 1) * 4 + col], values[(row + 1) * 4 + col + 1]];
    return patch.reduce((sum, value, index) => sum + value * kernels[preset].values[index], 0);
  }));

  const update = () => {
    const kernel = kernels[preset].values;
    const input = $("#convolution-input", root);
    input.innerHTML = values.map((value, index) => {
      const row = Math.floor(index / 4);
      const col = index % 4;
      const active = row >= selectedRow && row <= selectedRow + 1 && col >= selectedCol && col <= selectedCol + 1;
      return `<button type="button" data-input="${index}" class="${active ? "in-window" : ""}" aria-pressed="${value === 1}" aria-label="輸入第 ${row + 1} 列第 ${col + 1} 欄，值 ${value}">${value}</button>`;
    }).join("");
    $("#convolution-kernel", root).innerHTML = kernel.map(value => `<span>${Number(value.toFixed(2))}</span>`).join("");
    const output = calculate();
    const flat = output.flat();
    const scale = Math.max(1, ...flat.map(Math.abs));
    $("#convolution-output", root).innerHTML = flat.map((value, index) => {
      const row = Math.floor(index / 3);
      const col = index % 3;
      const selected = row === selectedRow && col === selectedCol;
      return `<button type="button" data-output="${index}" class="${selected ? "selected" : ""}" aria-pressed="${selected}" aria-label="輸出第 ${row + 1} 列第 ${col + 1} 欄，值 ${value.toFixed(2)}" style="--shade:${Math.round(15 + Math.abs(value) / scale * 60)}%">${Number(value.toFixed(2))}</button>`;
    }).join("");
    const patch = [values[selectedRow * 4 + selectedCol], values[selectedRow * 4 + selectedCol + 1], values[(selectedRow + 1) * 4 + selectedCol], values[(selectedRow + 1) * 4 + selectedCol + 1]];
    const products = patch.map((value, index) => value * kernel[index]);
    $("#convolution-equation", root).textContent = patch.map((value, index) => `${value}×${kernel[index] < 0 ? `(${kernel[index]})` : kernel[index]}`).join(" + ") + ` = ${products.reduce((sum, value) => sum + value, 0).toFixed(2)}`;
    $("#convolution-position", root).textContent = `${selectedRow},${selectedCol}`;
    $("#convolution-value", root).textContent = output[selectedRow][selectedCol].toFixed(2);
    $("#convolution-note", root).textContent = kernels[preset].note;
    $$("#convolution-presets button", root).forEach(button => {
      const active = button.dataset.preset === preset;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    $$("[data-input]", root).forEach(button => button.addEventListener("click", () => {
      const index = Number(button.dataset.input);
      values[index] = values[index] ? 0 : 1;
      update();
    }));
    $$("[data-output]", root).forEach(button => button.addEventListener("click", () => {
      const index = Number(button.dataset.output);
      selectedRow = Math.floor(index / 3);
      selectedCol = index % 3;
      update();
    }));
  };
  $$("#convolution-presets button", root).forEach(button => button.addEventListener("click", () => {
    preset = button.dataset.preset;
    update();
  }));
  $(".lab-reset", root).addEventListener("click", () => {
    values = [...initial]; preset = "edge"; selectedRow = 0; selectedCol = 0; update();
  });
  update();
}

function setupAttentionLab(root) {
  const tokens = ["我", "正在", "學習", "模型"];
  const logits = [[2.8, 0.7, 1.1, 0.2], [1.0, 2.5, 1.5, 0.6], [0.5, 1.4, 3.0, 1.0], [0.3, 0.8, 1.8, 2.6]];
  let selected = 2;
  const query = $("#attention-query", root);
  query.innerHTML = tokens.map((token, index) => `<button type="button" data-index="${index}" class="${index === selected ? "active" : ""}" aria-pressed="${index === selected}">${token}</button>`).join("");
  const map = $("#attention-map", root);
  map.innerHTML = `<caption class="sr-only">查詢詞元對鍵詞元的注意力權重</caption><thead><tr><th scope="col">Q＼K</th>${tokens.map(token => `<th scope="col">${token}</th>`).join("")}</tr></thead><tbody>${tokens.map((token, row) =>
    `<tr><th scope="row">${token}</th>${tokens.map((key, col) => `<td class="attention-cell" data-row="${row}" data-col="${col}" aria-label="${token} 對 ${key} 的注意力"></td>`).join("")}</tr>`
  ).join("")}</tbody>`;

  const update = () => {
    const temperature = Number($("#attention-temp", root).value);
    $("#attention-temp-value", root).textContent = temperature.toFixed(1);
    logits.forEach((row, rowIndex) => {
      const weights = softmax(row, temperature);
      weights.forEach((value, colIndex) => {
        const cell = $(`.attention-cell[data-row="${rowIndex}"][data-col="${colIndex}"]`, root);
        cell.style.setProperty("--weight", `${Math.round(value * 84)}%`);
        cell.textContent = `${Math.round(value * 100)}%`;
        cell.setAttribute("aria-label", `${tokens[rowIndex]} 對 ${tokens[colIndex]} 的注意力 ${(value * 100).toFixed(1)}%`);
        cell.classList.toggle("selected-row", rowIndex === selected);
        cell.classList.toggle("high-weight", value >= 0.38);
      });
    });
    const weights = softmax(logits[selected], temperature);
    const focus = weights.indexOf(Math.max(...weights));
    const entropy = -weights.reduce((sum, value) => sum + value * Math.log(value), 0);
    $("#attention-focus", root).textContent = tokens[focus];
    $("#attention-entropy", root).textContent = `分布熵 ${entropy.toFixed(2)} · ${entropy < 0.8 ? "聚焦" : "分散"}`;
    $("#attention-scaled-score", root).textContent = (logits[selected][focus] / temperature).toFixed(2);
    $("#attention-probability", root).textContent = `${(weights[focus] * 100).toFixed(1)}%`;
    $("#attention-formula-note", root).textContent = `查詢「${tokens[selected]}」對「${tokens[focus]}」的原始分數 ${logits[selected][focus].toFixed(1)} 除以溫度 ${temperature.toFixed(1)}，softmax 後取得 ${(weights[focus] * 100).toFixed(1)}%。`;
  };
  $$("button", query).forEach(button => button.addEventListener("click", () => {
    selected = Number(button.dataset.index);
    $$("button", query).forEach(item => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    update();
  }));
  $("#attention-temp", root).addEventListener("input", update);
  $(".lab-reset", root).addEventListener("click", () => {
    selected = 2;
    $("#attention-temp", root).value = "1";
    $$("button", query).forEach(button => {
      const active = Number(button.dataset.index) === selected;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    update();
  });
  update();
}

function setupDiffusionLab(root) {
  const rawSamples = Array.from({length: 60}, (_, index) => {
    const phase = index / 59 * Math.PI * 4;
    const clean = Math.sin(phase) * 0.82 + Math.sin(phase * 0.48) * 0.24;
    const raw = Math.sin((index + 1) * 12.9898) * 43758.5453;
    const noise = (raw - Math.floor(raw)) * 2 - 1;
    return {clean, noise};
  });
  const cleanRms = Math.sqrt(rawSamples.reduce((sum, item) => sum + item.clean ** 2, 0) / rawSamples.length);
  const noiseRms = Math.sqrt(rawSamples.reduce((sum, item) => sum + item.noise ** 2, 0) / rawSamples.length);
  const samples = rawSamples.map(item => ({clean: item.clean / cleanRms, noise: item.noise / noiseRms}));
  const slider = $("#diffusion-step", root);
  const points = values => values.map((value, index) => `${30 + index / 59 * 580},${150 - value * 92}`).join(" ");
  $("#clean-signal", root).setAttribute("points", points(samples.map(item => item.clean)));
  const update = () => {
    const step = Number(slider.value);
    const alpha = step / 100;
    const noisy = samples.map(item => Math.sqrt(1 - alpha) * item.clean + Math.sqrt(alpha) * item.noise);
    $("#noisy-signal", root).setAttribute("points", points(noisy));
    $("#diffusion-step-value", root).textContent = `${step} / 100`;
    const snr = alpha === 0 ? "∞" : `${(10 * Math.log10((1 - alpha + 0.001) / (alpha + 0.001))).toFixed(1)} dB`;
    $("#diffusion-snr", root).textContent = `SNR ${snr}`;
    const signalCoefficient = Math.sqrt(1 - alpha);
    const noiseCoefficient = Math.sqrt(alpha);
    $("#diffusion-signal-coefficient", root).textContent = signalCoefficient.toFixed(2);
    $("#diffusion-noise-coefficient", root).textContent = noiseCoefficient.toFixed(2);
    $("#diffusion-signal-share", root).style.width = `${(1 - alpha) * 100}%`;
    $("#diffusion-noise-share", root).style.width = `${alpha * 100}%`;
    $("#diffusion-formula-note", root).textContent = alpha === 0
      ? "此時資料完全來自乾淨訊號。"
      : alpha === 1
        ? "此時資料完全來自雜訊，乾淨訊號係數為 0。"
        : `訊號係數 ${signalCoefficient.toFixed(2)}、雜訊係數 ${noiseCoefficient.toFixed(2)}；係數平方才是兩者的功率比例。`;
    $("#diffusion-chart-description", root).textContent = `時間步 ${step}；訊號係數 ${signalCoefficient.toFixed(2)}，雜訊係數 ${noiseCoefficient.toFixed(2)}，SNR ${snr}。`;
    root.style.setProperty("--noise-level", alpha.toFixed(2));
  };
  slider.addEventListener("input", update);
  $(".lab-reset", root).addEventListener("click", () => { slider.value = "0"; update(); });
  update();
}

function setupReturnLab(root) {
  const presets = {
    immediate: {rewards: [5, 0, 0, 0, 0], label: "立即獎勵"},
    delayed: {rewards: [0, 0, 0, 0, 5], label: "延遲獎勵"},
    steady: {rewards: [1, 1, 1, 1, 1], label: "持續獎勵"},
  };
  let preset = "delayed";
  const gammaInput = $("#return-gamma", root);
  const update = () => {
    const gamma = Number(gammaInput.value);
    const rewards = presets[preset].rewards;
    const discounts = rewards.map((_, index) => gamma ** index);
    const contributions = rewards.map((reward, index) => reward * discounts[index]);
    const total = contributions.reduce((sum, value) => sum + value, 0);
    $("#return-gamma-value", root).textContent = gamma.toFixed(2);
    $("#return-equation", root).textContent = rewards.map((reward, index) => index === 0 ? `${reward}` : `${discounts[index].toFixed(2)}×${reward}`).join(" + ");
    $("#return-total", root).textContent = total.toFixed(2);
    $("#return-terms", root).innerHTML = rewards.map((reward, index) => `<div class="return-term"><span>t+${index + 1}</span><div class="return-bar-track"><i style="height:${Math.max(3, contributions[index] / 5 * 100)}%"></i></div><strong>${contributions[index].toFixed(2)}</strong><small>${gamma.toFixed(2)}<sup>${index}</sup> × ${reward}</small></div>`).join("");
    const horizon = gamma >= 1 ? "∞" : (1 / Math.max(0.001, 1 - gamma)).toFixed(1);
    $("#return-note", root).textContent = gamma === 0
      ? "γ = 0 時只保留第一筆獎勵，所有未來項都歸零。"
      : `${presets[preset].label}的五步回報為 ${total.toFixed(2)}；此 γ 的約略有效視野 1/(1−γ) = ${horizon} 步。`;
    $$("#return-presets button", root).forEach(button => {
      const active = button.dataset.preset === preset;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  };
  $$("#return-presets button", root).forEach(button => button.addEventListener("click", () => {
    preset = button.dataset.preset;
    update();
  }));
  gammaInput.addEventListener("input", update);
  $(".lab-reset", root).addEventListener("click", () => { preset = "delayed"; gammaInput.value = "0.9"; update(); });
  update();
}

const MATH_SYMBOL_GUIDE = {
  x: "輸入、樣本或目前狀態；精確意義要配合這一節的文字。",
  y: "目標值或模型輸出；有帽號時通常表示預測值。",
  w: "模型可學習的權重，控制對應輸入對結果的影響。",
  b: "偏置項，讓模型在輸入為零時仍能平移輸出。",
  d: "維度或特徵數，常用來界定加總範圍。",
  j: "索引，表示目前正在加總或比較的第 j 項。",
  k: "類別、時間距離或加總索引；看上下標可判斷角色。",
  t: "時間步或訓練步驟，描述計算發生的先後。",
  v: "速度或動量狀態，累積先前梯度的方向。",
  g: "梯度，指出目前參數讓損失上升最快的方向。",
  θ: "模型參數的集合；訓練會更新這些數值。",
  η: "學習率，控制每一步參數更新的幅度。",
  β: "平滑、動量或雜訊排程係數；角色由公式上下文決定。",
  z: "logit 或潛在表示；softmax 前的分數還不是機率。",
  p: "機率或機率分布，所有互斥類別的值通常總和為 1。",
  Q: "Query：目前位置提出的查詢。",
  K: "Key 或卷積核；在注意力中用來和 Query 比較，在 CNN 中是共享權重。",
  V: "Value：注意力權重真正要混合的內容。",
  X: "整批輸入表示或輸入矩陣。",
  W: "線性投影的可學習權重矩陣。",
  M: "遮罩，限制某些位置參與計算。",
  ε: "雜訊、擾動或誤差項。",
  γ: "折扣因子，控制較晚獎勵保留多少權重。",
  r: "單一時間步收到的獎勵。",
  G: "累積回報，把目前與未來獎勵依折扣加總。",
  J: "整體最佳化目標，訓練希望提高或降低的量。",
  π: "策略：在目前狀態下選擇各動作的機率分布。",
  E: "期望值，表示對指定資料或隨機變數取平均。",
};

function setupFormulaExplorers(root) {
  $$(".math-display", root).forEach((card, formulaIndex) => {
    const math = $("math", card);
    if (!math || $(".math-explore-toggle", card)) return;
    const symbols = [...new Set($$("mi", math).map(node => node.textContent.trim()).filter(Boolean))].slice(0, 10);
    if (!symbols.length) return;
    const panelId = `formula-explorer-${state.current?.slug || "chapter"}-${formulaIndex}`;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "math-explore-toggle";
    toggle.textContent = "拆解符號";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", panelId);
    const panel = document.createElement("div");
    panel.id = panelId;
    panel.className = "math-explorer";
    panel.hidden = true;
    panel.innerHTML = `<p>選一個符號，公式會標出它出現的位置。</p><div class="math-symbols"></div><output class="math-symbol-note" aria-live="polite">先從等號左邊問：這個公式最後要算出什麼？</output>`;
    const symbolList = $(".math-symbols", panel);
    symbols.forEach(symbol => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = symbol;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        $$("button", symbolList).forEach(item => item.setAttribute("aria-pressed", String(item === button)));
        $$("mi", math).forEach(identifier => identifier.classList.toggle("math-term-active", identifier.textContent.trim() === symbol));
        $(".math-symbol-note", panel).textContent = `${symbol}：${MATH_SYMBOL_GUIDE[symbol] || "這是公式中的變數或函數名稱。沿著等號兩側查看它被輸入、轉換或輸出的方式。"}`;
      });
      symbolList.appendChild(button);
    });
    toggle.addEventListener("click", () => {
      const expanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.textContent = expanded ? "收合拆解" : "拆解符號";
      panel.hidden = !expanded;
      if (!expanded) $$("mi", math).forEach(identifier => identifier.classList.remove("math-term-active"));
    });
    card.prepend(toggle);
    $("details.math-source", card)?.insertAdjacentElement("beforebegin", panel);
  });
}

function applyGlossary(root) {
  const terms = [...state.glossary].sort((a, b) => b.term.length - a.term.length);
  const used = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement.closest("code, pre, math, a, button, script, style, h1, h2, h3, h4, .lab-panel, .math-explorer")) return NodeFilter.FILTER_REJECT;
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

function searchTerm(value) {
  return normalize(value).replace(/[\s_\u2010-\u2015-]+/g, "");
}

function search(query) {
  const q = normalize(query);
  const results = $("#search-results");
  if (!q) {
    results.innerHTML = `<div class="search-empty">可搜尋章名、段落、術語與教材內文。按 <kbd>Esc</kbd> 關閉。</div>`;
    return;
  }
  // Chapter slugs and glossary entries supply English equivalents even when
  // a Traditional Chinese lesson contains only the translated term.
  const term = searchTerm(q);
  const translations = term ? state.glossary
    .filter(entry => searchTerm(entry.en || "") === term)
    .map(entry => normalize(entry.term)) : [];
  const ranked = state.chapters.map(chapter => {
    const title = normalize(chapter.title);
    const headings = normalize(chapter.headings.map(h => h.text).join(" "));
    const text = normalize(chapter.text);
    let score = 0;
    const slug = searchTerm(chapter.slug);
    if (term && slug === term) score += 90;
    else if (term && slug.includes(term)) score += 16;
    if (term && chapter.topics.some(topic => searchTerm(topic) === term)) score += 8;
    for (const translated of translations) {
      if (title.includes(translated)) score += 30;
      else if (headings.includes(translated)) score += 12;
      else if (text.includes(translated)) score += 3;
    }
    if (title.includes(q)) score += 30;
    if (headings.includes(q)) score += 12;
    const matches = text.split(q).length - 1;
    score += Math.min(matches, 12);
    const pos = text.indexOf(q);
    const snippet = pos >= 0 ? chapter.text.slice(Math.max(0, pos - 55), pos + q.length + 105) : chapter.text.slice(0, 150);
    return {chapter, score, snippet};
  }).filter(x => x.score > 0).sort((a,b) => b.score - a.score).slice(0, 20);
  results.innerHTML = ranked.length ? ranked.map(({chapter, snippet}) => `<a class="search-result" href="#/chapter/${encodeURIComponent(chapter.slug)}"><strong>${highlight(chapter.title, query)}</strong><span>${highlight(snippet, query)}…</span></a>`).join("") : `<div class="search-empty">找不到「${escapeHTML(query)}」。可改用英文術語或較短關鍵字。</div>`;
  $$(".search-result", results).forEach(link => link.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    $("#search-dialog").close();
    // The lesson root survives asynchronous chapter changes and same-page searches.
    const lesson = $("#lesson");
    lesson.focus({preventScroll: true});
    if (link.hash === location.hash) lesson.scrollIntoView({block: "start"});
  }));
}

function setupGlobalUI() {
  $(".skip-link").addEventListener("click", event => {
    event.preventDefault();
    const lesson = $("#lesson");
    lesson.focus({preventScroll: true});
    lesson.scrollIntoView({block: "start"});
  });
  $("#menu-toggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  document.addEventListener("click", event => {
    if (innerWidth <= 780 && $("#sidebar").classList.contains("open") && !event.target.closest("#sidebar, #menu-toggle")) $("#sidebar").classList.remove("open");
  });

  const dialog = $("#search-dialog");
  const input = $("#search-input");
  const openSearch = () => { dialog.showModal(); setTimeout(() => input.focus(), 0); search(input.value); };
  $("#search-toggle").addEventListener("click", openSearch);
  input.addEventListener("input", () => search(input.value));
  input.addEventListener("keydown", event => {
    if (event.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    $(".search-result")?.click();
  });
  document.addEventListener("keydown", event => {
    if ((event.key === "/" && !event.target.matches("input, textarea")) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
      event.preventDefault(); openSearch();
    }
  });

  const storedTheme = readSetting("leedl-theme");
  if (["light", "dark"].includes(storedTheme)) document.documentElement.dataset.theme = storedTheme;
  else if (matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.dataset.theme = "dark";
  $("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    writeSetting("leedl-theme", next);
  });

  const sizes = ["1rem", "1.1rem", "1.2rem"];
  const storedSize = Number(readSetting("leedl-font-index"));
  let sizeIndex = Number.isInteger(storedSize) && sizes[storedSize] ? storedSize : 0;
  document.documentElement.style.setProperty("--reading-size", sizes[sizeIndex]);
  $("#font-toggle").addEventListener("click", () => {
    sizeIndex = (sizeIndex + 1) % sizes.length;
    document.documentElement.style.setProperty("--reading-size", sizes[sizeIndex]);
    writeSetting("leedl-font-index", sizeIndex);
    showToast(`教材字級 ${Math.round(parseFloat(sizes[sizeIndex]) * 100)}%`);
  });

  $("#reset-progress").addEventListener("click", () => {
    if (!confirm("要清除這個瀏覽器中的章節完成記號及全部作答紀錄嗎？")) return;
    state.completed.clear(); saveProgress();
    for (const chapter of state.chapters) writeSetting(quizKey(chapter.slug), null);
    if (state.current) loadChapter(state.current.slug);
  });

  window.addEventListener("scroll", updateReadingProgress, {passive: true});
  window.addEventListener("resize", updateReadingProgress, {passive: true});

  window.addEventListener("hashchange", () => {
    const route = parseRoute();
    loadChapter(route.slug, route.anchor);
  });
}

function updateReadingProgress() {
  const progress = $("#reading-progress");
  if (!progress) return;
  const available = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  progress.style.transform = `scaleX(${Math.min(1, Math.max(0, window.scrollY / available))})`;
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
    if (!location.hash) location.replace(`#/chapter/${encodeURIComponent(parseRoute().slug)}`);
    else {
      const route = parseRoute();
      await loadChapter(route.slug, route.anchor);
    }
  } catch (error) {
    $("#lesson").innerHTML = `<div class="lesson-inner"><h1>網站資料載入失敗</h1><p>${escapeHTML(String(error))}</p><p>請先執行建置指令，再透過本機 HTTP 伺服器或 GitHub Pages 開啟。</p></div>`;
  }
}

init();
