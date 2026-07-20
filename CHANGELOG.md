# Changelog

## 0.4.0. 2026-07-21

- 將互動元件直接放在所解釋的數學公式旁，不再與正文分離。
- 新增 softmax／交叉熵、卷積逐項乘加與折扣回報三個公式視覺化。
- 強化線性回歸、注意力與擴散實驗，使公式代入、圖形與文字解釋同步更新。
- 為所有區塊公式加入可鍵盤操作的符號拆解與同步標亮。
- 以內容 manifest 統一管理互動目標與無 JavaScript fallback，並驗證公式索引。
- 改善注意力表格語意、動態 SVG 文字替代、擴散訊號正規化與 reduced-motion 支援。

## 0.3.0. 2026-07-20

- 將教材數學式改為建置期產生的原生 MathML，並保留可展開的 TeX 原文。
- 新增線性回歸、注意力熱圖與擴散時間軸三個可鍵盤操作的互動視覺化。
- 重整章節開場、閱讀進度、行動版與研究雷達的資訊層級。
- 依 `tutorial-creator` 的預測、操作、觀察、解釋節奏補上無 JavaScript 靜態實驗解讀。
- 新增並分級標示 10 筆截至 2026 年 7 月複核的原始研究來源。
- 更新 `tutorial-creator` 與 `hung-yi-lee-skill` 的來源快照，補強問題先於方法與 punchline 式教學節奏。
- 修正 Pages artifact 設定，並以 GitHub Pages API 回報的正式網址為準。

## 0.2.0. 2026-07-20

- 完成 20 章臺灣繁體中文教學重編稿的逐句校訂。
- 產生 804 句可追溯校訂紀錄，並保留檔案、行號與 SHA-256。
- 套用公開勘誤，區分文字修正與未重製圖版。
- 將建置改為固定本地內容，不再把 Homework Notebook 當成完整教材。
- 移除執行期 CDN，加入靜態研究更新頁與無網路核心閱讀能力。
- 更新 GitHub Pages workflow 至 `upload-pages-artifact@v4`。
- 校正 reservoir sampling、Shapley 值與 affordance map 的臺灣繁中用語。
- 新增可重現的 GitHub repository 建立、push 與 Pages 啟用腳本。
- 將 Pages workflow 對齊 GitHub 官方 actions 版本與權限需求。

## 0.1.0. 2026-07-20

- 建立 LEE DL Tutorial 的臺灣繁體中文轉換管線。
- 加入響應式互動網站、全文搜尋、閱讀進度、深色模式與字級控制。
- 加入主題式觀念檢核、答案解釋與章末遷移問題。
- 加入策展論文、資料更新、arXiv 題名核對與當年度候選檢索。
- 加入來源 commit、skill 雜湊、術語證據與第三方授權保存。
- 加入 GitHub Pages workflow、建置檢查與瀏覽器 smoke test。
