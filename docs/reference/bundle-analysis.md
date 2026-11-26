# Bundle analysis

PR 的 `check` job 以 `npm run build -- --analyze` 執行一次 Turbopack build，
將 `.next/diagnostics/` 與 client JavaScript 上傳為 `bundle-diagnostics`。
`bundle-analysis` job 下載此 artifact 後計算報告，不重新 build。

## 本機執行

```sh
npm ci
npm run build -- --analyze
node scripts/bundle-analysis.mjs report
```

產出位於 `.next/diagnostics/bundle-analysis/`：

- `summary.md`：Bundle Size（含上限、使用率與狀態）、Knip 兩張表。
- `bundle-report.json`：各路由的原始 byte 數、差異、預算狀態與 Knip 摘要。
- `knip.json`：Knip 完整清單。
- `route-bundle-stats.json`：Next.js 原始路由分析資料。

First Load JS 包含 Next.js 列出的頁面、layout 與共用 client chunks；
每個路由內同一路徑僅計算一次。未壓縮大小以實際檔案 byte 數加總，
並驗證與 Next.js 統計一致；gzip 是每個獨立 JS 檔經 Node.js gzip 壓縮後的大小總和。
路由處理器與靜態圖片等沒有 First Load JS 的項目不在 Next.js 的統計清單中。

## master 基準

Release workflow 的 `bundle-baseline` job 在 `release` 成功後獨立安裝、build，
執行 `node scripts/bundle-analysis.mjs baseline`，上傳 `bundle-baseline.json`。
原 release job 不依賴分析結果，發版完成後才執行基準建置。

PR 尋找最新成功的 master Release workflow run 中未過期的 `bundle-baseline` artifact，
缺少時往前找；無可用基準、權限不足、下載失敗或內容無效時，差異顯示 `–`。
新增路由沒有對應基準時也顯示 `–`。差異以未壓縮 byte 數相減。
第一次合併此功能之前尚無基準，這是預期行為。

## Dependency analysis 與 budget

`knip.json` 將 CI helper 與分析腳本列為入口，並將 `axios`、`socket.io-client`
列為預留依賴，不檢查這兩個套件。其他未使用的套件、檔案、export 等發現完整保留，
不自動刪除。PR 表格每類最多列出十項；完整清單在 artifact。

`bundle-budgets.json` 的 `routes` 對應路由與未壓縮 First Load JS 上限（正整數 bytes）。
目前全部為 `null`，未列出的新路由也視為未設定。

| 使用率 | 狀態 |
| --- | --- |
| 低於 90% | ✅ |
| 90% 至 100%（含邊界） | ⚠️ |
| 超過 100% | ❌ |
| 未設定 | ⚪ 未設定 |

三項分析結果僅供參考，超出 budget 或 Knip 有發現不會使 job 失敗。
缺少或無效的路由統計、缺少 chunk、大小不一致、設定錯誤及 Knip 執行錯誤會使 job 失敗。

## PR 留言與權限

分析 job 使用 `actions: read` 下載跨 run 基準，以及 `pull-requests: write` 更新留言。
以固定標記尋找 bot 留言，每次 push 更新同一則。PR workflow 以 workflow 名稱與 PR 編號
分組設定 concurrency（無 PR 編號時使用 ref），新 run 會取消同組的舊 run，
涵蓋 `check` 與 `bundle-analysis`；不同 PR 或不同 workflow 使用不同群組。
留言前另核對 PR 最新 head SHA，略過舊 commit 的報告。
報告同時寫入 workflow summary 與 artifact。

GitHub 對 fork PR 的 token 不提供寫入留言權限，因此 fork PR 保留 summary 與 artifact，
略過留言。baseline job 不留言。
