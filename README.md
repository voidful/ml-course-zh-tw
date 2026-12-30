# 李宏毅深度學習。臺灣繁體中文互動版

本專案把 `datawhalechina/leedl-tutorial` 的課程結構重編為 20 章臺灣繁體中文互動教材。正文不是原書逐字轉錄。每章都標示來源與改寫邊界，並將互動題、研究更新及原始論文連結分開呈現。

教學架構參考 `voidful/tutorial-creator`。繁中用語與編輯原則參考 `voidful/hung-yi-lee-skill` 及 `voidful/michelin`。網站預設採靜態建置，不需要帳號或後端服務。

[文件](docs) · [Python 套件設定](pyproject.toml) · [相依套件](requirements.txt) · [測試](tests)

## 目前範圍

- 20 章繁中教學重編稿。
- 逐句校訂紀錄。每句包含檔案、行號與 SHA-256。
- 公開勘誤套用紀錄。
- 全文搜尋、響應式章節導覽、深色模式、字級控制與本機閱讀進度。
- 建置期原生 MathML；不依賴 MathJax CDN，並可展開查看 TeX 原文。
- 六個公式旁互動視覺化：線性回歸、softmax／交叉熵、卷積乘加、注意力熱圖、擴散係數與折扣回報。
- 每個區塊公式都可逐項拆解符號；互動會同步更新數值代入、圖形與文字解釋。
- 每個互動都附有緊鄰原公式的無 JavaScript 靜態解讀。
- 觀念檢核中的公式題保留 MathML，也附上文字讀法。純文字閱讀時仍能分辨根號與下標。
- 章節學習目標、觀念檢核、答案解釋與遷移問題。
- 依主題策展的原始論文與資料更新，含截至 2026 年 7 月複核的研究雷達。
- GitHub Pages 自動建置與部署 workflow。

這個範圍不等於對 356 頁紙本或完整 PDF 進行頁碼對齊校樣。完整原書逐字校對需要合法取得的 PDF 文字層、頁面影像與逐頁來源對照。

## 遠端發布目標

發布倉庫為 `voidful/ml-course-zh-tw`，預設分支為 `main`。`.github/workflows/pages.yml` 會在 `main` 更新後重新校訂、建置、測試並部署 GitHub Pages。正式網站為 <https://eric-lam.com/ml-course-zh-tw/>；`voidful.github.io` 網址會依 Pages 設定轉址到這個自訂網域。部署方式見 `docs/PUBLISHING.md`。

## 校訂證據

```bash
python scripts/editorial_audit.py
```

輸出：

- `reports/EDITORIAL_REVIEW.md`
- `reports/editorial-review.json`
- `reports/editorial-sentences.csv`
- `docs/ERRATA_APPLIED.md`

## 接續上次的學習

- 按 `/` 開啟搜尋。輸入 `Self-Attention`、`self attention` 或「自注意力」，按 Enter 即可前往第 6 章。選取搜尋結果後，按 Tab 即可到「前往觀念檢核」或「回顧作答結果」。
- 想核對答案時，按「回看相關段落」。讀完後按段落下方的「回到觀念檢核」，會保留這一頁的選項或解析。若有可展開的詞彙，Tab 會先經過詞彙按鈕。
- 按章首的「前往觀念檢核」作答，再按「檢查答案」。已送出的選項和解析會儲存在這個瀏覽器。回到章首可按「回顧作答結果」，想再練一次就按「重新作答」。題目內容有變時會忽略舊作答。
- 是否完成本章由你決定。按「標記為已完成」才會增加課程進度。沒有指定章節的首頁會開啟上次讀過的一章，直接連到章節的網址仍然優先。
- 「重設學習進度」會清除章節完成記號與作答紀錄。這些紀錄只存在本機，不會上傳或跨裝置同步。若瀏覽器拒絕儲存，仍可閱讀及練習。

## 本機建置

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
make check
python -m http.server 8000 --directory site
```

開啟 `http://localhost:8000`。

已安裝 Playwright 與 Chromium 的環境可另外執行：

```bash
make browser-smoke
```

這項測試會檢查桌面版、行動版、搜尋、閱讀進度與無 JavaScript 閱讀路徑，並輸出 `reports/browser-smoke.json`。截圖存入 `test-results/`，報告中的路徑從專案根目錄算起。

## 發布至 GitHub Pages

已安裝並登入 GitHub CLI 後執行：

```bash
./scripts/publish_github.sh
```

完整發布假設與部署後檢查見 `docs/PUBLISHING.md`。

## 內容與程式邊界

- `content/` 是經編輯的章節正文。
- `scripts/build.py` 將內容編譯為靜態網站。
- `scripts/terminology.py` 保存臺灣繁中術語決策。
- `scripts/references.py` 保存經策展的原始研究來源。
- `site/` 包含網站殼層及建置輸出。
- `reports/` 保存逐句校訂與品質證據。

## 授權與出處

來源教材採 CC BY-NC-SA 4.0。本重編內容保留原作者、來源、修改說明、非商業限制與相同方式分享要求。網站程式碼的授權見 `LICENSE-CODE`。來源教材與第三方研究仍由各自授權規範。
