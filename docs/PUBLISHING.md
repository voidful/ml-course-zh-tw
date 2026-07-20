# GitHub Pages 發布

## 遠端發布目標

- 倉庫：`voidful/ml-course-zh-tw`
- 分支：`main`
- 部署 workflow：`.github/workflows/pages.yml`
- 正式網址：`https://eric-lam.com/ml-course-zh-tw/`
- GitHub Pages 網址：`https://voidful.github.io/ml-course-zh-tw/`（依設定轉址到正式網址）

本機可執行 `make publish`。發布腳本會建立或連接公開倉庫、把 Pages build type 設為 `workflow`、推送 `main`，再由 GitHub Actions 建置與部署。正式網址以 GitHub Pages API 與 deployment 回傳的 `page_url` 為準。

## 發布前門檻

```bash
make check
make browser-smoke
```

`make check` 必須同時通過：

- 20 章內容清單與檔案雜湊。
- 全章逐句校訂報告。
- 臺灣繁體中文與術語檢查。
- 互動版章節與無 JavaScript 閱讀頁。
- 來源版本、授權與研究資料。

`make browser-smoke` 需要 Playwright 與 Chromium。它會檢查桌面版、手機版、搜尋、閱讀進度、無 JavaScript 閱讀頁、外部請求與 console 錯誤。

## 一鍵發布

在具備 GitHub CLI 與有效登入的工作站執行：

```bash
./scripts/publish_github.sh
```

腳本會建立或沿用 `voidful/ml-course-zh-tw`、推送 `main`、將 Pages 設為 `build_type=workflow`，再主動觸發 `pages.yml`。

## Pages workflow

`.github/workflows/pages.yml` 會在 `main` 更新或手動觸發時執行逐句校訂、網站建置與 deterministic checks。部署工作只取得 `pages: write` 與 `id-token: write` 權限。

GitHub Pages 第一次發布前，倉庫管理者必須在 `Settings → Pages → Build and deployment` 將來源設為 **GitHub Actions**，或使用具備 Pages write 權限的 REST API 建立 `build_type: workflow` 的 Pages site。

## 部署後驗證

1. workflow 的 build 與 deploy 工作均成功。
2. deployment output 顯示正式 page URL。
3. 正式網址、20 個靜態章節頁與 `research.html` 均回傳 HTTP 200。
4. 手機與桌面版可導覽。
5. 停用 JavaScript 後仍能從首頁進入全部章節。
