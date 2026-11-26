# 聊天室測試與 AC 對照（AWA-131）

## 執行方式

Node 24，先執行 `npm ci`。Vitest 只有 `unit`、`integration` 兩個 projects；E2E 由 Playwright 執行，沒有 tooling project。

| 指令 | 範圍 |
| --- | --- |
| `npm test` | Unit 與 Integration（一次 Vitest 執行） |
| `npm run test:unit` | schema、排序、socket factory、hook 狀態與清理 |
| `npm run test:integration` | 真實 React 元件／hooks／protocol，只有 socket factory 注入 fake；另有本機真實 Socket.IO |
| `npm run test:coverage` | 一次執行兩個 projects 並計算合併 coverage；包含所有列出的受測檔，即使未 import |
| `npm run test:mutation` | Stryker：protocol、兩個 chat hooks，僅 Unit／DOM Integration，不啟動真實 server／瀏覽器 |
| `npm run test:e2e` | Chromium 核心流程與 WebKit 的 `@input`／`@layout` 回歸 |
| `npm run test:e2e:all` | Chromium、Firefox、WebKit 各執行完整 8 案，共 24 案（`CHAT_E2E_FULL=1`） |
| `CHAT_SYSTEM_SOCKET_URL=https://chat-room-api-f4vb.onrender.com npm run test:e2e:system` | 獨立的真實後端流程；會傳送帶 AWA-131 標籤的訊息，不在一般 CI 執行 |

先執行 `npx playwright install --with-deps chromium firefox webkit`。在限制寫入的 Cloud 執行器可設定 `PLAYWRIGHT_BROWSERS_PATH=/tmp/awa131-browsers`。若已有系統 Chromium，可使用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium`，不影響 CI 預設使用 Playwright 配對的版本。

E2E 每次先 production build，再啟動 `next start`，不使用 dev server。一般測試為 `127.0.0.1:3100`，測試 Socket.IO server 為 `127.0.0.1:4100`；真實系統測試在既有後端允許的 `http://localhost:5173` 服務本機 production build，不修改後端 CORS 名單。若執行器需要代理，系統測試沿用 `HTTPS_PROXY`，loopback 直連。

## 測試邊界與故障控制

`tests/support/chat-server.ts` 只被測試載入，應用程式無此模組或控制 endpoint。CLI 啟動必須明確設定 `CHAT_TEST_SERVER=1`，只綁定 loopback。測試可拒絕 join/send、延遲或省略 ack、回覆非法 ack、控制廣播、傳送重複／亂序／非法廣播、關閉並恢復連線。每案重設故障狀態；瀏覽器 contexts 與 Socket.IO server 均釋放連線。

- Unit 直接驗證 socket connection state、membership、send guard、callback 失效與清理。
- DOM Integration 保留既有聊天室測試，執行真實元件／hooks／schema；不 mock useChatRoom 或 useChatSocket。
- 本機 Socket.IO Integration 執行真實 factory、WebSocket 握手、wire payload、ack、實際 timer 逾時、重連及連線釋放。
- 瀏覽器測試使用獨立 contexts 互傳，使用實際焦點、鍵盤、hit testing 與 viewport 斷言；IME 以 composition／keydown 事件重現，不能取代實體手機鍵盤與原生輸入法的人工驗證。
- 真實 Render 系統測試與 fixture 測試分開執行及報告；一般 E2E 通過不代表 Render 全流程通過。

## 後端契約核對

2026-11-26 已讀取 [REST Docs](https://chat-room-api-f4vb.onrender.com/docs) 的 Swagger 文件及 [Socket Docs](https://chat-room-api-f4vb.onrender.com/asyncapi/)（HTTP 200），並核對目前部署 commit `ae2e444` 的 gateway／AsyncAPI 原始碼。

| 前端實際契約 | 核對結果與測試 |
| --- | --- |
| `room:join` | 只有 `{nickname, identity}`，identity 為 host/member，不傳 roomId；join ack 為 `{ok:true}` 或 `{ok:false,error:{code,message}}` |
| `message:send` | 只有 `{content}`，成功 ack 必須有 messageId；ack 不能直接新增訊息 |
| `message:new` | messageId、roomId、content、createdAt、sender.nickname／identity；驗證後才加入，以時間／ID 排序及去重 |
| Transport | Socket Docs 為 `EIO=4&transport=websocket`，factory 與實際連線皆驗證 |
| REST | 聊天室元件與 hooks 沒有呼叫 REST endpoint；`http.ts` 只是尚未被聊天功能使用的基礎設施，因此不複製 `/echo`、message-jobs 等 REST 測試 |

文件描述後端 nickname 1–32、送出 content 1–5000；本票不新增前端長度限制，僅驗證既有前端需求。測試替身不是後端所有驗證規則的完整實作。

## AC 對照

以下 AC 編號依各 issue「Acceptance Criteria」的列出順序。Unit／DOM／本機 wire 與 E2E 驗證層不同，不要求每一條重複測試。

| Issue／AC | 可追溯案例 | 檔案 | 驗證方式／結果 |
| --- | --- | --- | --- |
| AWA-110 AC1 暱稱與 host/member 欄位 | validates nickname、chat wire contract、two independent contexts | `src/components/chat-room.integration.test.tsx`、`src/lib/chat-protocol.test.ts`、`tests/e2e/chat.spec.ts` | 已通過 |
| AWA-110 AC2 join payload 與成功 ack 前停用 | validates nickname、joins when connection becomes available、blocks sends during rejoin | 同上及 `src/hooks/use-chat-room.test.tsx` | 已通過 |
| AWA-110 AC3 收送完整廣播且發送者不重複 | clears input only on send success、two independent contexts、actual factory wire | DOM Integration、E2E、`tests/socket.integration.test.ts` | 已通過 |
| AWA-110 AC4 排序／去重／角色顏色 | broadcast ordering、sorts broadcasts、duplicate out-of-order | protocol Unit、DOM Integration、E2E | 已通過；瀏覽器驗證 class 與顯示角色 |
| AWA-110 AC5 ack 成功清空、失敗保留錯誤 | preserves failed drafts、handles timeout、real timeout and server failure | DOM Integration、E2E | 已通過 |
| AWA-110 AC6 斷線保留、重連重新加入且禁止提前送出 | rejoins after disconnect、disconnect preserves loaded messages、blocks sends during rejoin | hook Unit、DOM Integration、E2E | 已通過；不自動重送、不補離線訊息 |
| AWA-110 AC7 響應式操作 | accessible retry at 390／820 | E2E | 390×667、820×667，實際 scroll/click 與無水平溢位 |
| AWA-124 AC1 選字 Enter 不送出 | supports IME、WebKit confirming Enter、keyboard composition | DOM Integration、E2E `@input` | 自動事件回歸；原生 IME 仍可人工複核 |
| AWA-124 AC2 keyCode 229 防護 | WebKit confirming Enter after compositionend | DOM Integration、E2E `@input` | 已通過 |
| AWA-124 AC3 一般 Enter 正常送出 | WebKit confirming Enter、keyboard composition | DOM Integration、E2E `@input` | 已通過；Shift+Enter 換行 |
| AWA-125 AC1 成功後焦點保留 | keeps focused composer after success、keyboard delayed ack | DOM Integration、E2E `@input` | 已通過 |
| AWA-125 AC2 失敗／逾時焦點及草稿 | keeps focused composer after failure/timeout、real timeout | DOM Integration、E2E `@input` | 已通過，E2E 等待真實 10 秒逾時 |
| AWA-125 AC3 等待 ack 不重複送出 | blocks duplicate sends、keyboard delayed ack | Unit、DOM Integration、E2E `@input` | 已通過，檢查 server request 次數 |
| AWA-125 AC4 手機鍵盤不因 disabled 收起 | keeps focused composer editable、390 layout retry | DOM Integration、E2E | 可自動驗證 enabled/focus；實體手機虛擬鍵盤顯示須人工複核，未宣稱完成 |
| AWA-126 AC1 390×667 可送出 | accessible retry at 390 | E2E `@layout` | 已通過 |
| AWA-126 AC2 錯誤增加仍可存取 | accessible retry at 390 | E2E `@layout` | 長錯誤後 scroll、hit testing、click 成功 |
| AWA-126 AC3 多行增高不裁切 | accessible retry at 390 | E2E `@layout` | textarea 實際 140px、可捲動並重試 |
| AWA-127 AC1 >700px 長錯誤可存取 | accessible retry at 820 | E2E `@layout` | 已通過 |
| AWA-127 AC2 140px 輸入框可存取 | accessible retry at 820 | E2E `@layout` | 已通過 |
| AWA-127 AC3 改內容後可重試 | accessible retry at 820 | E2E `@layout` | 檢查新的廣播與草稿清空 |
| AWA-128 AC1 使用 Render URL | 環境 schema／Socket URL；既有部署證據及真實系統測試 | `src/lib/env-schema.test.ts`、`src/lib/socket.test.ts`、`tests/e2e/system.spec.ts` | 既有正式站 Console 已證實請求 wss://chat-room-api-f4vb.onrender.com；環境設定為獨立部署操作 |
| AWA-129 AC1 WebSocket-only | owned websocket-only factory、actual factory handshake | socket Unit、本機 wire Integration | 已通過；server 僅接受 WebSocket，記錄 transport 名稱 |
| AWA-109 AC1 安裝與 App Router／TypeScript | npm ci、typecheck、production build | `package.json`、CI `check` | 既有本地建置及 Vercel READY 證據；本票重新執行驗證 |
| AWA-109 AC2 套件與設定 | 既有架構與 package.json 靜態檢查 | `package.json`、`src/app/providers.tsx`、`src/lib/*`、`src/stores/*` | 人工檢查；不為未使用的基礎設施新增測試 |
| AWA-109 AC3 Vercel 獨立部署 | 既有 Production READY | Vercel deployment `dpl_BXNqyKsdKc4fNm1R9THAUhrycz6b` | 2026-11-26，commit `8f96ba7`（1.1.1），既有部署證據；本票不觸發正式部署 |

## CI 與合併條件

`ci.yml` 為 `check → tests → bundle-analysis`。check 保留 lint、typecheck、`build --analyze` 與 artifact 上傳；tests 一次執行 Vitest+coverage，再執行 mutation 與 Chromium/WebKit E2E，上傳 coverage、mutation、JUnit、Playwright HTML／失敗 trace／截圖。bundle-analysis 只改 needs，原有步驟與 budgets 保留；release workflow 不改。

Coverage 的整體門檻為 Statements／Lines／Functions 80%、Branches 75%；protocol 與兩個 chat hooks 每檔為 90%／85%。Stryker break threshold 為 80%，不排除難以測試的行為來拉高分數。存活 mutant 審查見 `chat-mutation-review.md`。

GitHub `master` branch protection API 回覆 `403 Resource not accessible by integration`，不能讀取或保留既有必要檢查後安全更新。**待管理員**在既有 branch protection／ruleset 的必要 status checks 中新增 `tests`，保留所有原有 checks。不要建立放寬既有規則的新規則取代它們。

## 本次結果

驗證日期：2026-11-26（Asia/Taipei）。
- lint、typecheck、`build --analyze` 與 diff scope 檢查通過。
- Mutation score：94.64%，212 killed／12 survived／5 runtime errors，存活項目逐項審查見 `chat-mutation-review.md`。
- Unit／Integration：84 案，7 檔通過。包含 55 個 Unit 案例、27 個 DOM Integration 案例、2 個真實本機 Socket.IO 案例。
- 合併 coverage：Statements 98.27%、Lines 98.08%、Functions 97.29%、Branches 96.09%；核心檔案各自門檻通過。
- Production build E2E：Chromium、Firefox、WebKit 各 8 案，合計 24 案通過。PR 執行其中 Chromium 8 案與 WebKit `@input`／`@layout` 4 案。
- 本機 Cloud 缺少 root 安裝工具，使用官方 Debian 套件解壓至 `/tmp` 並逐一檢查動態載入；因 Playwright 的 ldconfig 系統快取探測看不到使用者函式庫，這次本機執行只略過 host requirement probe，未跳過測試或停用瀏覽器安全防護。Firefox 於允許正常 OS sandbox 的命令環境執行。CI 使用標準 `playwright install --with-deps`，沒有上述本機覆寫。
- 真實 Render wire：以兩個真實 Socket.IO client、既有允許的 localhost Origin、環境提供的代理及 CA trust 完成 WebSocket 連線、兩人 join、send ack 與接收方廣播的 messageId／content 一致性檢查，通過。
- 真實 Render browser：`test:e2e:system` 已執行，瀏覽器 WSS 回報 `ERR_CERT_AUTHORITY_INVALID`，無法在此 Cloud 環境完成瀏覽器到 Render 的完整驗收。未停用 TLS 驗證；不能把上述本機 E2E 或真實 wire 結果視為這項 browser system 測試通過。獨立報告位置為 `tests/artifacts/system/`，可在信任該代理 CA 的環境重跑。
- `tests` 必要合併檢查待管理員完成，原因見上節，未修改其他保護規則。

所有生成報告保存在 `coverage/` 與 `tests/artifacts/`，不提交生成檔。
