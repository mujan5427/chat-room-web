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
