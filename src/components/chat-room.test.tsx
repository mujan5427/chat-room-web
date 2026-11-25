// @vitest-environment jsdom
import { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createChatSocket } from "@/lib/socket";
import { ChatRoom } from "./chat-room";

vi.mock("@/lib/socket", () => ({ createChatSocket: vi.fn() }));
type Ack = (error: Error | null, data?: unknown) => void;
let handlers: Map<string, Set<(data?: unknown) => void>>;
let requests: { event: string; payload: unknown; ack: Ack }[];
let socket: {
  connected: boolean;
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  timeout: ReturnType<typeof vi.fn>;
  emit: ReturnType<typeof vi.fn>;
  io: { on: ReturnType<typeof vi.fn>; off: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  handlers = new Map();
  requests = [];
  socket = {
    connected: false,
    on: vi.fn((event: string, fn: (data?: unknown) => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)?.add(fn);
    }),
    off: vi.fn((event: string, fn: (data?: unknown) => void) =>
      handlers.get(event)?.delete(fn),
    ),
    connect: vi.fn(),
    disconnect: vi.fn(),
    timeout: vi.fn(() => socket),
    emit: vi.fn((event: string, payload: unknown, ack: Ack) =>
      requests.push({ event, payload, ack }),
    ),
    io: { on: vi.fn(), off: vi.fn() },
  };
  vi.mocked(createChatSocket).mockReturnValue(
    socket as unknown as NonNullable<ReturnType<typeof createChatSocket>>,
  );
});
afterEach(cleanup);

function event(name: string, data?: unknown) {
  act(() => {
    if (name === "connect") socket.connected = true;
    if (name === "disconnect") socket.connected = false;
    handlers.get(name)?.forEach((handler) => handler(data));
  });
}
function request(name: string) {
  const found = requests.findLast((item) => item.event === name);
  if (!found) throw new Error(`No request for ${name}`);
  return found;
}
function enter(nickname = "  范范  ", identity = "member") {
  fireEvent.change(screen.getByLabelText("暱稱"), {
    target: { value: nickname },
  });
  fireEvent.change(screen.getByLabelText("身份別"), {
    target: { value: identity },
  });
  fireEvent.click(screen.getByRole("button", { name: "加入聊天室" }));
}
function ready() {
  render(<ChatRoom />);
  event("connect");
  enter();
  act(() => request("room:join").ack(null, { ok: true }));
}
const message = (
  id: string,
  createdAt = "2026-11-25T08:00:00.000Z",
  identity = "member",
) => ({
  messageId: id,
  roomId: "server-room",
  createdAt,
  content: `message ${id}`,
  sender: { nickname: identity === "host" ? "Andy" : "范范", identity },
});

it("validates nickname and waits for a trimmed, room-free join acknowledgment", () => {
  render(<ChatRoom />);
  event("connect");
  enter("   ");
  expect(requests).toHaveLength(0);
  expect(screen.getByRole("alert").textContent).toContain("請填寫暱稱");
  enter("  范范  ", "host");
  expect(request("room:join").payload).toEqual({
    nickname: "范范",
    identity: "host",
  });
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    true,
  );
  act(() => request("room:join").ack(null, { ok: true }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    false,
  );
});

it("joins when a connection becomes available after profile submission", () => {
  render(<ChatRoom />);
  enter();
  expect(requests).toHaveLength(0);
  event("connect");
  expect(request("room:join").payload).toEqual({
    nickname: "范范",
    identity: "member",
  });
});

it("shows join failures and keeps the composer disabled until a retry succeeds", () => {
  render(<ChatRoom />);
  event("connect");
  enter();
  act(() =>
    request("room:join").ack(null, {
      ok: false,
      error: { code: "INVALID", message: "暱稱無法使用" },
    }),
  );
  expect(screen.getByRole("alert").textContent).toBe("暱稱無法使用");
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    true,
  );
  enter("新的暱稱");
  act(() => request("room:join").ack(null, { ok: true }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    false,
  );
});

it("clears input only on send success and displays only the server broadcast once", () => {
  ready();
  const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
  fireEvent.change(input, { target: { value: "大家好" } });
  fireEvent.click(screen.getByRole("button", { name: "送出訊息" }));
  expect(request("message:send").payload).toEqual({ content: "大家好" });
  expect(input.value).toBe("大家好");
  expect(screen.queryByRole("article")).toBeNull();
  act(() => request("message:send").ack(null, { ok: true, messageId: "a" }));
  expect(input.value).toBe("");
  expect(screen.queryByRole("article")).toBeNull();
  event("message:new", message("a"));
  event("message:new", message("a"));
  expect(screen.getAllByRole("article")).toHaveLength(1);
});

it("preserves failed drafts and displays the server error message", () => {
  ready();
  const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
  fireEvent.change(input, { target: { value: "請保留這段" } });
  fireEvent.click(screen.getByRole("button", { name: "送出訊息" }));
  act(() =>
    request("message:send").ack(null, {
      ok: false,
      error: { code: "REJECTED", message: "目前無法傳送" },
    }),
  );
  expect(input.value).toBe("請保留這段");
  expect(screen.getByRole("alert").textContent).toBe("目前無法傳送");
});

it("sorts broadcasts by timestamp then messageId and distinguishes both identities", () => {
  ready();
  event("message:new", message("z", "2026-11-25T08:01:00Z"));
  event("message:new", message("b"));
  event("message:new", message("a", undefined, "host"));
  expect(
    screen
      .getAllByRole("article")
      .map((node) => node.querySelector(".message-content")?.textContent),
  ).toEqual(["message a", "message b", "message z"]);
  expect(screen.getByText("Andy").className).toContain("host-name");
  expect(screen.getAllByText("范范")[0]?.className).toContain("member-name");
  expect(
    screen
      .getAllByRole("article")[0]
      ?.querySelector("time")
      ?.getAttribute("datetime"),
  ).toBe("2026-11-25T08:00:00.000Z");
});

it("rejoins after disconnect, ignores stale acknowledgments, and retains loaded messages", () => {
  ready();
  event("message:new", message("a"));
  const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
  fireEvent.change(input, { target: { value: "離線時保留" } });
  fireEvent.click(screen.getByRole("button", { name: "送出訊息" }));
  const oldSend = request("message:send");
  event("disconnect");
  expect(input.disabled).toBe(true);
  event("connect");
  expect(request("room:join").payload).toEqual({
    nickname: "范范",
    identity: "member",
  });
  expect(input.disabled).toBe(true);
  act(() => oldSend.ack(null, { ok: true, messageId: "old" }));
  expect(input.value).toBe("離線時保留");
  act(() => request("room:join").ack(null, { ok: true }));
  expect(input.disabled).toBe(false);
  expect(screen.getAllByRole("article")).toHaveLength(1);
});

it("rejects late join acknowledgments from an older connection", () => {
  render(<ChatRoom />);
  event("connect");
  enter();
  const oldJoin = request("room:join");
  event("disconnect");
  event("connect");
  act(() => oldJoin.ack(null, { ok: true }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    true,
  );
});

it("keeps sending disabled after a failed rejoin and allows an explicit retry", () => {
  ready();
  event("disconnect");
  event("connect");
  act(() =>
    request("room:join").ack(null, {
      ok: false,
      error: { code: "RETRY", message: "請重新加入" },
    }),
  );
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    true,
  );
  expect(screen.getByRole("alert").textContent).toBe("請重新加入");
  enter();
  act(() => request("room:join").ack(null, { ok: true }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    false,
  );
});

it("does not enable sending after a join timeout or invalid response", () => {
  render(<ChatRoom />);
  event("connect");
  enter();
  act(() => request("room:join").ack(new Error("timeout")));
  expect(screen.getByRole("alert").textContent).toContain("逾時");
  enter();
  act(() => request("room:join").ack(null, { unexpected: true }));
  expect(screen.getByRole("alert").textContent).toContain("無法確認加入結果");
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    true,
  );
});

it("handles timeout and malformed acknowledgments without losing the draft", () => {
  ready();
  const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
  fireEvent.change(input, { target: { value: "稍後重試" } });
  fireEvent.click(screen.getByRole("button", { name: "送出訊息" }));
  act(() => request("message:send").ack(new Error("timeout")));
  expect(input.value).toBe("稍後重試");
  expect(screen.getByRole("alert").textContent).toContain("逾時");
  fireEvent.click(screen.getByRole("button", { name: "送出訊息" }));
  act(() => request("message:send").ack(null, { ok: true }));
  expect(input.value).toBe("稍後重試");
});

it("ignores malformed broadcasts and does not render HTML as markup", () => {
  ready();
  event("message:new", { content: "bad" });
  expect(screen.queryByRole("article")).toBeNull();
  event("message:new", {
    ...message("a"),
    content: '<img src=x onerror="alert(1)">',
  });
  expect(screen.getByRole("article").querySelector("img")).toBeNull();
  expect(screen.getByRole("article").textContent).toContain("<img");
});

it("supports IME composition, shift-enter, and blocks blank or duplicate sends", () => {
  ready();
  const input = screen.getByLabelText("訊息內容");
  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(requests.filter((item) => item.event === "message:send")).toHaveLength(
    0,
  );
  fireEvent.change(input, { target: { value: "你好" } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(requests.filter((item) => item.event === "message:send")).toHaveLength(
    0,
  );
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(requests.filter((item) => item.event === "message:send")).toHaveLength(
    1,
  );
});

it("cleans up all listeners in Strict Mode and starts empty on a fresh mount", () => {
  const view = render(
    <StrictMode>
      <ChatRoom />
    </StrictMode>,
  );
  event("connect");
  enter();
  act(() => request("room:join").ack(null, { ok: true }));
  event("message:new", message("a"));
  expect(screen.getAllByRole("article")).toHaveLength(1);
  view.unmount();
  expect(
    [...handlers.values()].every((listeners) => listeners.size === 0),
  ).toBe(true);
  render(<ChatRoom />);
  expect(screen.queryByRole("article")).toBeNull();
});

it("shows a disconnected empty state when no server is configured", () => {
  vi.mocked(createChatSocket).mockReturnValue(null);
  render(<ChatRoom />);
  expect(screen.getByRole("status").textContent).toBe("聊天室未連線");
  expect(screen.getByLabelText<HTMLTextAreaElement>("訊息內容").disabled).toBe(
    true,
  );
});

it.each(["中文選字", "日本語の変換"])(
  "does not send the WebKit confirming Enter after compositionend: %s",
  (content) => {
    ready();
    const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
    input.focus();
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: content } });
    fireEvent.compositionEnd(input, { data: content });
    const confirmationAllowed = fireEvent.keyDown(input, {
      key: "Enter",
      isComposing: false,
      keyCode: 229,
    });
    expect(
      requests.filter((item) => item.event === "message:send"),
    ).toHaveLength(0);
    expect(input.value).toBe(content);
    expect(document.activeElement).toBe(input);
    // Do not prevent the IME's confirmation action.
    expect(confirmationAllowed).toBe(true);

    const ordinaryEnterAllowed = fireEvent.keyDown(input, {
      key: "Enter",
      isComposing: false,
      keyCode: 13,
    });
    expect(ordinaryEnterAllowed).toBe(false);
    expect(
      requests.filter((item) => item.event === "message:send"),
    ).toHaveLength(1);
    expect(request("message:send").payload).toEqual({ content });
  },
);

const ackOutcomes = ["success", "failure", "timeout"] as const;
function finishSend(outcome: (typeof ackOutcomes)[number]) {
  act(() => {
    if (outcome === "timeout")
      request("message:send").ack(new Error("timeout"));
    else if (outcome === "failure")
      request("message:send").ack(null, {
        ok: false,
        error: { code: "REJECTED", message: "請重試" },
      });
    else request("message:send").ack(null, { ok: true, messageId: "sent" });
  });
}

it.each(ackOutcomes)(
  "keeps the focused composer editable while sending and after %s",
  (outcome) => {
    ready();
    const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
    input.focus();
    fireEvent.change(input, { target: { value: "第一則訊息" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.disabled).toBe(false);
    expect(input.readOnly).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "傳送中" })
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(
      requests.filter((item) => item.event === "message:send"),
    ).toHaveLength(1);
    finishSend(outcome);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe(outcome === "success" ? "" : "第一則訊息");
    fireEvent.change(input, { target: { value: "繼續聊天" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(
      requests.filter((item) => item.event === "message:send"),
    ).toHaveLength(2);
  },
);

it.each(ackOutcomes)("preserves edits made while waiting for %s", (outcome) => {
  ready();
  const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
  fireEvent.change(input, { target: { value: "已送出的訊息" } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.change(input, { target: { value: "等待期間的新草稿" } });
  finishSend(outcome);
  expect(input.value).toBe("等待期間的新草稿");
  expect(request("message:send").payload).toEqual({ content: "已送出的訊息" });
});

it.each(ackOutcomes)(
  "does not steal focus from another control after %s",
  (outcome) => {
    render(
      <>
        <ChatRoom />
        <button type="button">其他操作</button>
      </>,
    );
    event("connect");
    enter();
    act(() => request("room:join").ack(null, { ok: true }));
    const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
    input.focus();
    fireEvent.change(input, { target: { value: "傳送測試" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const other = screen.getByRole("button", { name: "其他操作" });
    other.focus();
    finishSend(outcome);
    expect(document.activeElement).toBe(other);
  },
);

it("preserves an edited draft even if the user changes it back to the submitted text", () => {
  ready();
  const input = screen.getByLabelText<HTMLTextAreaElement>("訊息內容");
  fireEvent.change(input, { target: { value: "相同文字" } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.change(input, { target: { value: "編輯中" } });
  fireEvent.change(input, { target: { value: "相同文字" } });
  finishSend("success");
  expect(input.value).toBe("相同文字");
});
