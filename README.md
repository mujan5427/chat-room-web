# Chat Room Web

獨立部署的聊天室前端，使用 Next.js App Router、TypeScript 與 Tailwind CSS。
本次提供前端基礎架構及準備中首頁；聊天室 API、身份驗證、房間與訊息介面待後續功能串接。

## 本機開發

使用 Node.js 24 LTS 與 npm（版本要求見 `package.json`）。

```sh
nvm use
npm ci
cp .env.example .env.local
npm run dev
```

開啟 http://localhost:3000。後端環境變數可留白，首頁不依賴 server 啟動。

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

`typecheck` 會先產生 App Router 型別，可在乾淨 checkout 直接執行。
CI 會執行以上檢查與 production build。

## 目錄與職責

```text
src/
  app/                    App Router 頁面、layout、全域樣式及 Query Provider
  hooks/use-chat-socket   Socket.IO 連線狀態、錯誤、重連與清理
  lib/env-schema          Zod 公開環境變數 schema
  lib/env                 以明確的 process.env 存取支援 Next.js 編譯替換
  lib/http                Axios instance，15 秒 timeout
  lib/query-client        QueryClient factory，避免跨 server request 共用 cache
  lib/socket              關閉自動連線的 Socket.IO client factory
  stores/chat-ui-store    Zustand client UI state（目前選取的房間）
```

- **TanStack Query**：透過根層 `Providers` 提供，負責 API 資料、快取與 mutations。
  Queries 預設 60 秒 stale time、失敗重試一次；mutations 不自動重試。
- **Axios**：統一從 `@/lib/http` 匯入 `http`，網路與 HTTP 錯誤交給 query/mutation 呼叫端呈現。
- **Zustand**：僅存 UI state，不複製 Query cache 內的房間或訊息資料。
- **Zod**：在資料進入應用程式的邊界驗證。環境變數已套用 schema；
  後續 API 請先用 `http.get<unknown>()` 取得資料，再以對應的 Zod schema `.parse(response.data)` 回傳給 query。
- **Socket.IO**：在未來的聊天室 client component 呼叫一次 `useChatSocket()`，將 `socket` 分享給子元件。
  回傳 `socket`、`status` 與 `error`；hook 會管理連線、重連狀態、移除自身 listeners 並在卸載時 disconnect。
  功能元件使用 `socket.on(event, handler)` 註冊事件時，須在自身 effect cleanup 呼叫 `socket.off(event, handler)`。
  事件名稱與 payload schema 應依 server 契約定義，本架構尚未假設聊天事件格式。

## 環境變數

| 變數 | 用途 | 未設定時 |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | 獨立 REST server 的完整 HTTP(S) base URL，例如 `https://api.example.com/v1/` | Axios 使用 `/api`；此專案目前沒有 API routes |
| `NEXT_PUBLIC_SOCKET_URL` | 獨立 Socket.IO server 的 HTTP(S) URL，例如 `https://socket.example.com` | 不建立 Socket.IO 連線，狀態為 `disabled` |

空字串視為未設定。格式錯誤會由 Zod 提早拒絕，production build 也會檢查。
`NEXT_PUBLIC_*` 在 build 時寫入前端 bundle，請勿放入密鑰；修改後需重新部署。
Socket.IO 預設使用 `/socket.io` path，採預設 polling/WebSocket 升級與重連機制。
後端須允許本機及 Vercel 網域的 CORS；HTTPS 網站應連接 HTTPS 後端。

## Vercel 部署

1. 在 Vercel 匯入 `mujan5427/chat-room-web` repository。
2. 保持自動偵測的 **Next.js** framework、repository root `.`，Node.js 使用 **24.x**（由 `engines` 宣告）。
3. 使用預設 install/build/output 設定：lockfile 讓 Vercel 使用 npm，build 為 `npm run build`，output 由 Next.js 管理。
4. 如需串接後端，在 Vercel 的 Production / Preview 環境分別設定上述公開環境變數，再部署。
5. 確認部署首頁正常回應。後端尚未設定時，準備中首頁仍可正常顯示。

不需自訂 `vercel.json`、自訂 server 或額外 rewrite。Socket.IO server 應部署至可維持長連線的獨立服務；
本 repository 僅部署前端。請勿把外部 API 的路徑 rewrite 到 Next.js 首頁。

## 自動發版

CI 分為 `setup → check → release` 三個 job。`setup` 依 `.nvmrc` 設定 Node.js、執行一次 `npm ci`，
並將 `node_modules` 打包成 tar.gz artifact（保留一天），保留 symbolic links 與執行權限。
`check` 與 `release` 使用相同 Node.js 版本，下載該次 workflow 的依賴 artifact 後執行各自步驟，
不再重複安裝依賴。每個 job 的 runner 彼此隔離，因此仍各自取得程式碼並設定 Node.js。
`setup` 失敗會阻擋後續 jobs；`check` 失敗也會阻擋發版。artifact 過期後須重跑整個 workflow。

GitHub Actions 在 push 到 `master` 且 `check` job 的 lint、型別檢查、測試與 production build
全部通過後執行 `npm run release`。PR、其他分支及 tag push 不會發版。
發版 job 會取得完整 Git 歷史與 tags，並以 concurrency 避免同時執行發版。

版本完全由 semantic-release 依上次發版 tag 之後的 Conventional Commits 決定：

| Commit | 版本變動 |
| --- | --- |
| `fix(chat): handle disconnect` | patch |
| `feat(chat): support reactions` | minor |
| `feat(api)!: change message format` 或包含 `BREAKING CHANGE:` footer | major |
| 只有 `docs`、`chore`、`test` 等非 breaking commits | 不發版 |

若同一批包含多種變動，採最高版本等級。沒有既有 release tag 時，首次符合發版條件的版本預設為 `1.0.0`。
semantic-release 會產生 release notes、建立 `<version>` tag 與同名 GitHub Release（例如 `1.0.1`），所有版本號皆不含前綴。
`@semantic-release/npm` 在發版 runner 的 prepare 階段更新 `package.json` 與 `package-lock.json`，
但設定 `npmPublish: false`，不發布 npm 套件；本專案維持 `private: true`。
接著 `@semantic-release/git` 只提交 `package.json` 與 `package-lock.json` 並推送回 `master`，
commit 訊息為 `chore(release): <version> [skip ci]`；semantic-release 再將該 commit 標記為同版本 tag，
並建立 GitHub Release。正式版本仍以 Git tag / GitHub Release 為準，版本檔與該次發版一致。
release commit 的 `[skip ci]` 與 `GITHUB_TOKEN` 的事件限制避免重複觸發發版；原始變更必須先通過全部檢查。
請勿自行 bump version 或建立發版 tag。

### 舊版本遷移

首次執行新流程時，release job 會將舊的帶前綴 tag（例如 `v1.0.0`）轉為 `1.0.0`，
新 tag 保留完全相同的 Git object。既有 GitHub Release 會改為同名無前綴版本，保留 Release ID、內容與附件，
確認後才刪除舊 tag。若新名稱已指向不同 Git object、Release 不可變，或缺少 tag 修改權限，流程會失敗並停止發版，
不會覆寫現有 tag。遷移可重複執行；後續只會處理尚未轉換的舊 tag。
舊 tag 與 Release URL 可能失效，外部引用需改用新名稱。repository 的版本檔已先校正為目前正式版本 `1.0.0`；
下一次發版仍由 semantic-release 依正式 tag 與新 commits 判定，不會重新從初始版本開始。

發版使用 GitHub Actions 自動提供的 `GITHUB_TOKEN`，僅 release job 取得 `contents: write`，
不需要 npm token 或個人 PAT。已關閉 issue / PR 自動留言與標籤，不需對應寫入權限。
release job 需要推送版本檔至 `master`，以及建立、遷移版本 tags 的權限。
若 repository rules 要求所有變更走 PR、限制 bot push 或 tag 建立／刪除，須由管理員確認現有發版身份符合規則；
workflow 不會停用分支保護、使用 force push 或自動繞過規則。權限不足時應修正身份／規則相容性後再發版。
可在有 GitHub 存取權限的環境執行 `npm run release -- --dry-run` 預覽下一次版本與 release notes；
dry run 不會建立 tag 或 Release，也不會執行 prepare 階段。

### GitHub repository 設定

在 repository 的 **Settings → General** 設定：

1. **Default branch**：`master`，新 PR 預設以此為目標；建立 PR 時也應確認 base 為 `master`。
2. **Pull Requests**：啟用 **Allow rebase merging**，關閉 **Allow merge commits** 與 **Allow squash merging**，
   以 **Rebase and merge** 保留每筆 Conventional Commit，讓 semantic-release 正確判定版本。

這些設定由 GitHub 管理，不會因合併 workflow 自動套用。每筆 PR commit 都應符合 Conventional Commits，
不能只依賴 PR 標題。請勿手動執行 `npm version`，也不要另外建立版本判定或更新腳本。
