# 聊天室串接

首頁使用 `ChatRoom`，由 `useChatRoom` 管理加入、訊息與 acknowledgment，
底層沿用 `useChatSocket` 的連線與 listener 清理。

## 連線設定

在本機 `.env.local` 或部署環境設定 `NEXT_PUBLIC_SOCKET_URL`，值為後端
Socket.IO server 的 HTTP(S) URL。後端須允許前端 origin 的 CORS。
公開環境變數在 build 時寫入前端，變更後需重新 build / 部署。
未設定時顯示未連線狀態，不建立 socket，也不產生範例訊息。

## 事件契約（AWA-106）

| 事件           | 方向            | Payload                                                                     |
| -------------- | --------------- | --------------------------------------------------------------------------- |
| `room:join`    | client → server | `{ nickname, identity }`                                                    |
| `message:send` | client → server | `{ content }`                                                               |
| `message:new`  | server → client | `{ messageId, roomId, content, createdAt, sender: { nickname, identity } }` |

client 不傳送 roomId；身份別僅接受 `host`、`member`，不代表權限。
暱稱去除前後空白且不可空白。加入成功回覆 `{ ok: true }`；
送出成功回覆 `{ ok: true, messageId }`；失敗皆為 `{ ok: false, error: { code, message } }`。
Zod 在 socket 邊界驗證回覆與廣播，格式不符時不啟用送出或加入無效訊息。

## 狀態與資料生命週期

1. 使用者填寫暱稱、身份別，按「加入聊天室」。若尚未連線，保留提交的資料等待連線。
2. 連線後送出 room:join，成功 acknowledgment 前停用輸入與送出。
3. 送出訊息後等待 acknowledgment，期間輸入框保持可編輯及原有焦點，但不可再次送出。
   成功時僅清空未再編輯的原草稿，不覆蓋等待期間的新編輯；失敗顯示 server error.message，
   保留目前草稿。成功、失敗或逾時皆不主動移動焦點。
4. 訊息僅由 message:new 加入，依 messageId 去重、createdAt 升序排序，
   時間相同時依 messageId 字串順序排序。時間以使用者的本機時區顯示。
5. 斷線時立即停用送出，保留已載入訊息與草稿。重連時使用最後提交的暱稱與身份別
   再次加入，收到成功 acknowledgment 才恢復送出。舊連線的延遲回覆無效。
6. 重新載入頁面時重設所有資料，不載入聊天紀錄，不保存於 localStorage。

acknowledgment 逾時為 10 秒；逾時後保留內容並顯示可重試的錯誤。
不自動重新送出訊息，避免斷線期間形成重複發言。
連線恢復不補回漏收的訊息；已收到的訊息仍保留於目前頁面。

## 驗證

`src/components/chat-room.test.tsx` 驗證加入與送出 acknowledgment、排序、去重、
角色顏色、錯誤、輸入法、重連、舊回覆失效、Strict Mode 清理及重新掛載後清空。
可配合兩個瀏覽器頁面連至 AWA-106 server，分別以 host 與 member 驗證廣播。
