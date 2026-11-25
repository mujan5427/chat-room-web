"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useChatRoom } from "@/hooks/use-chat-room";
import { identitySchema, type ChatProfile } from "@/lib/chat-protocol";

function ChatMark() {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path
        d="M7 5h18a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H14l-7 5v-5a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M10 12h12M10 17h8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ChatRoom() {
  const chat = useChatRoom();
  const [nickname, setNickname] = useState("");
  const [identity, setIdentity] = useState<ChatProfile["identity"]>("member");
  const [draft, setDraft] = useState("");
  const draftRevision = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const locked = ["joining", "joined", "waiting"].includes(chat.membership);
  const status =
    chat.connection === "disabled"
      ? "聊天室未連線"
      : chat.connection === "disconnected" || chat.connection === "error"
        ? "連線中斷，正在重試"
        : chat.connection === "connecting"
          ? "正在連線"
          : chat.membership === "joining"
            ? "正在加入聊天室"
            : chat.canSend
              ? "已加入聊天室"
              : "連線已就緒";
  const guidance =
    chat.connection === "disabled"
      ? "聊天室暫時無法連線，請稍後再試。"
      : chat.canSend
        ? "Enter 送出，Shift + Enter 換行"
        : chat.profile
          ? "連線並成功加入後，即可傳送訊息。"
          : "填寫上方資料，加入後即可開始對話。";

  useEffect(() => {
    if (list.current && stickToBottom.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [chat.messages]);

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    chat.join(nickname, identity);
    if (nickname.trim()) setNickname(nickname.trim());
  }
  function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const submittedRevision = draftRevision.current;
    chat.send(draft, () => {
      if (draftRevision.current === submittedRevision) setDraft("");
      stickToBottom.current = true;
    });
  }

  return (
    <main className="chat-page">
      <header className="page-header">
        <div className="brand">
          <span className="brand-mark">
            <ChatMark />
          </span>
          <div>
            <h1>聊天室</h1>
            <p>每一段連結，從一句話開始。</p>
          </div>
        </div>
        <span
          className={`connection-status ${chat.canSend ? "is-online" : ""}`}
          role="status"
        >
          <span aria-hidden="true" />
          {status}
        </span>
      </header>
      <section className="chat-panel" aria-label="多人聊天室">
        <form className="join-form" onSubmit={join} noValidate>
          <div className="field">
            <label htmlFor="nickname">暱稱</label>
            <input
              id="nickname"
              autoComplete="nickname"
              placeholder="想讓大家怎麼稱呼你？"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              disabled={locked}
              aria-describedby="join-note"
            />
          </div>
          <div className="field">
            <label htmlFor="identity">身份別</label>
            <select
              id="identity"
              value={identity}
              disabled={locked}
              onChange={(event) =>
                setIdentity(identitySchema.parse(event.target.value))
              }
            >
              <option value="member">member</option>
              <option value="host">host</option>
            </select>
          </div>
          <button className="join-button" type="submit" disabled={locked}>
            {chat.membership === "joined"
              ? "已加入"
              : chat.membership === "joining"
                ? "加入中…"
                : chat.membership === "waiting"
                  ? "等待連線…"
                  : "加入聊天室"}
          </button>
          <p id="join-note" className="join-note">
            用一個暱稱，開始今天的對話。
            <span className="identity-key">
              <span className="host-name">host</span>／
              <span className="member-name">member</span>
            </span>
          </p>
        </form>
        <div className="conversation-heading">
          <h2>即時對話</h2>
          <span>{chat.messages.length} 則訊息</span>
        </div>
        <div
          ref={list}
          className="message-list"
          role="log"
          aria-label="聊天室訊息"
          aria-live="polite"
          aria-relevant="additions"
          onScroll={() => {
            const node = list.current;
            if (node)
              stickToBottom.current =
                node.scrollHeight - node.scrollTop - node.clientHeight < 80;
          }}
        >
          {chat.messages.length === 0 ? (
            <div className="empty-chat">
              <span className="empty-mark">
                <ChatMark />
              </span>
              <h3>對話從這裡開始</h3>
              <p>
                {chat.canSend
                  ? "還沒有訊息，先向大家打個招呼吧。"
                  : "輸入暱稱、選擇身份別，和大家聊聊。"}
              </p>
            </div>
          ) : (
            chat.messages.map((message) => (
              <article key={message.messageId} className="chat-message">
                <div className="message-meta">
                  <span
                    className={`sender-name ${message.sender.identity}-name`}
                  >
                    {message.sender.nickname}
                  </span>
                  <span
                    className={`identity-badge ${message.sender.identity}-name`}
                  >
                    {message.sender.identity}
                  </span>
                  <time
                    dateTime={message.createdAt}
                    title={new Date(message.createdAt).toLocaleString("zh-TW")}
                  >
                    {new Intl.DateTimeFormat("zh-TW", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    }).format(new Date(message.createdAt))}
                  </time>
                </div>
                <p className="message-content">{message.content}</p>
              </article>
            ))
          )}
        </div>
        <div className="composer-area">
          {(chat.error || chat.connectionError) && (
            <p className="chat-error" role="alert">
              {chat.error ?? "暫時無法連線，正在重試。"}
            </p>
          )}
          <form className="composer" onSubmit={send}>
            <label className="sr-only" htmlFor="message">
              訊息內容
            </label>
            <textarea
              id="message"
              placeholder="說點什麼吧！"
              rows={1}
              value={draft}
              disabled={!chat.canSend}
              aria-busy={chat.isSending}
              aria-describedby="composer-guidance"
              onChange={(event) => {
                ++draftRevision.current;
                setDraft(event.target.value);
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  // WebKit may end composition before dispatching its confirming Enter.
                  event.nativeEvent.keyCode !== 229
                ) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            <button
              className="send-button"
              type="submit"
              disabled={!chat.canSend || chat.isSending || !draft.trim()}
              aria-label={chat.isSending ? "傳送中" : "送出訊息"}
            >
              <span>{chat.isSending ? "傳送中…" : "送出"}</span>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="m4 4 17 8-17 8 3-8-3-8Z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
                <path d="M7 12h13" stroke="currentColor" strokeWidth="1.7" />
              </svg>
            </button>
          </form>
          <p id="composer-guidance" className="composer-guidance">
            {guidance}
          </p>
        </div>
      </section>
      <footer className="page-footer">
        訊息僅保留於目前頁面，重新整理後將清空。
        <span>重新連線不會補回離線期間的訊息。</span>
      </footer>
    </main>
  );
}
