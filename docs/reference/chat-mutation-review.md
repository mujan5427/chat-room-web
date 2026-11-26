# AWA-131 核心 mutation 審查

2026-11-26：Stryker 10.1.1 + Vitest 5.1.1 已以 dry run 及完整執行驗證相容。範圍為 protocol、use-chat-room、use-chat-socket；Unit 與 DOM Integration 執行，真實 Socket.IO 與瀏覽器不對每個 mutant 啟動。

**最終 score 94.64%**：212 killed、12 survived、0 no coverage、5 runtime errors；門檻 80%。未以 excludeMutations 或 Stryker disable 註解隱藏存活項目。

高風險 callback 失效、membership／send guard、error 清理、未加入廣播與連線錯誤可送出狀態，均由直接 hook 測試驗證。以下逐項審查最後所有存活項目。

| ID | 檔案／行 | 變異 | 審查與處理 |
| --- | --- | --- | --- |
| 1 | `src/hooks/use-chat-room.ts:24` | BooleanLiteral → `true` | sending 的初始值在任何合法送出前均由 requestJoin 重設為 false；未加入時另有 joined guard。初始 true 對可達送出流程等價。 |
| 9 | `src/hooks/use-chat-room.ts:34` | BooleanLiteral → `true` | 斷線後 sending 的值會在下一次 requestJoin 重設；斷線 send 已由 socket/joined guard 阻擋。 |
| 10 | `src/hooks/use-chat-room.ts:35` | ArrayDeclaration → `["Stryker was here"]` | 空依賴陣列換成固定字串陣列，兩者每次 render 都是相同依賴，等價。 |
| 15 | `src/hooks/use-chat-room.ts:39` | OptionalChaining → `socket.connected` | requestJoin 只由已確認存在的 socket listener 或 socket?.connected 分支呼叫；函式內 optional chaining 是額外防禦。保留原碼。 |
| 53 | `src/hooks/use-chat-room.ts:66` | ArrayDeclaration → `[]` | socket 由 useState 持有，掛載期間不更換；[socket] 與 [] 在目前生命週期等價。不為 mutation 分數改 production code。 |
| 96 | `src/hooks/use-chat-room.ts:97` | ArrayDeclaration → `[]` | socket 與兩個 useCallback 依賴在目前掛載生命週期皆穩定；listener 清理已有 StrictMode、unmount 與 callback 失效測試。 |
| 209 | `src/hooks/use-chat-socket.ts:39` | ArrayDeclaration → `[]` | socket 掛載期間不更換，[socket] 與 [] 目前等價；connection listener/manager listener 與 disconnect 清理皆有斷言。 |
| 250 | `src/lib/chat-protocol.ts:40` | EqualityOperator → `a.messageId <= b.messageId` | 等 ID 比較在去重後不會出現；對唯一 ID，< 與 <= 等價。 |
| 253 | `src/lib/chat-protocol.ts:40` | ConditionalExpression → `true` | 第一個比較未成立且 IDs 唯一時一定為 >；該判斷改 true 對可達輸入等價。 |
| 254 | `src/lib/chat-protocol.ts:40` | ConditionalExpression → `false` | 比較器將正值改成 0，在目前 V8 穩定排序與既有唯一 ID 測資無可觀察差異；已覆蓋正反到達及同時戳案例。列為排序契約風險，保留原比較器，未排除 mutant。 |
| 255 | `src/lib/chat-protocol.ts:40` | EqualityOperator → `a.messageId >= b.messageId` | 等 ID 被去重，> 與 >= 對可達輸入等價。 |
| 256 | `src/lib/chat-protocol.ts:40` | EqualityOperator → `a.messageId <= b.messageId` | 改成 <= 使正比較變 0；與 254 同類，保留原比較器並由三瀏覽器實際亂序廣播測試補強。未標記為已 kill。 |

Runtime errors：protocol IDs 216、219、221、223、225 將 discriminated union 的 discriminant／分支改成無法建立的 Zod schema，匯入時即失敗。Stryker 將它們列為 runtime error，未將其宣稱為 assertion kill。完整 JSON／HTML 為 CI `chat-test-evidence` artifact 的 `coverage/mutation/`。

未新增 production 行為或調低門檻來改善分數。存活項目有明確可達性／重疊 guard 說明；254、256 的排序契約風險持續由單元、DOM 與跨瀏覽器亂序／去重測試防護，後續若調整排序實作應重新執行 mutation。
