// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Socket } from "socket.io-client";
import { createChatSocket } from "@/lib/socket";
import { useChatRoom } from "./use-chat-room";
vi.mock("@/lib/socket", () => ({ createChatSocket: vi.fn() }));
type Ack = (error: Error | null, raw?: unknown) => void;
const handlers = new Map<string, Set<(raw?: unknown) => void>>();
let requests: { name: string; payload: unknown; ack: Ack }[];
let socket: ReturnType<typeof makeSocket>;
function makeSocket() {
  const socket = {
    connected: false,
    on: vi.fn((name: string, handler: (raw?: unknown) => void) => {
      const set = handlers.get(name) ?? new Set();
      set.add(handler);
      handlers.set(name, set);
    }),
    off: vi.fn((name: string, handler: (raw?: unknown) => void) => {
      handlers.get(name)?.delete(handler);
    }),
    connect: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn(), off: vi.fn() },
    timeout: vi.fn(() => socket),
    emit: vi.fn((name: string, payload: unknown, ack: Ack) => {
      requests.push({ name, payload, ack });
    }),
  };
  return socket;
}
beforeEach(() => {
  handlers.clear();
  requests = [];
  socket = makeSocket();
  vi.mocked(createChatSocket).mockReturnValue(socket as unknown as Socket);
});
afterEach(cleanup);
function event(name: string, raw?: unknown) {
  act(() => {
    if (name === "connect") socket.connected = true;
    if (name === "disconnect") socket.connected = false;
    handlers.get(name)?.forEach((h) => h(raw));
  });
}
function latest() {
  const value = requests.at(-1);
  if (!value) throw new Error("Expected request");
  return value;
}
function ready() {
  const view = renderHook(useChatRoom);
  event("connect");
  act(() => view.result.current.join("  nick  ", "host"));
  act(() => latest().ack(null, { ok: true }));
  return view;
}
it("starts idle and ignores broadcasts before a profile is submitted", () => {
  const { result } = renderHook(useChatRoom);
  expect(result.current.membership).toBe("idle");
  expect(result.current.profile).toBeNull();
  expect(result.current.messages).toEqual([]);
  expect(result.current.error).toBeNull();
  expect(result.current.isSending).toBe(false);
  event("message:new", { bad: true });
  event("connect");
  expect(result.current.error).toBeNull();
  expect(result.current.canSend).toBe(false);
  expect(requests).toHaveLength(0);
  const success = vi.fn();
  act(() => result.current.send("not joined", success));
  expect(success).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
  event("disconnect");
  expect(result.current.membership).toBe("idle");
});
it("uses exact ack timeout and blocks whitespace, concurrent and disconnected sends", () => {
  const { result } = ready();
  expect(socket.timeout).toHaveBeenCalledWith(10000);
  const success = vi.fn();
  act(() => result.current.send("  \n ", success));
  expect(requests).toHaveLength(1);
  act(() => result.current.send("content", success));
  expect(result.current.isSending).toBe(true);
  act(() => result.current.send("duplicate", success));
  expect(requests).toHaveLength(2);
  const sent = latest();
  expect(sent).toMatchObject({
    name: "message:send",
    payload: { content: "content" },
  });
  event("disconnect");
  expect(result.current.isSending).toBe(false);
  expect(result.current.membership).toBe("waiting");
  act(() => result.current.send("offline", success));
  act(() => sent.ack(null, { ok: true, messageId: "stale" }));
  expect(success).not.toHaveBeenCalled();
  expect(requests).toHaveLength(2);
});
it("invalidates pending callbacks on unmount and removes only owned listeners", () => {
  const external = vi.fn();
  handlers.set("message:new", new Set([external]));
  const view = ready();
  const success = vi.fn();
  act(() => view.result.current.send("pending", success));
  const sent = latest();
  view.unmount();
  act(() => sent.ack(null, { ok: true, messageId: "late" }));
  expect(success).not.toHaveBeenCalled();
  expect(handlers.get("message:new")).toEqual(new Set([external]));
  expect(socket.disconnect).toHaveBeenCalledOnce();
});
it("does not enable a join callback when the socket is disconnected without a delivered event", () => {
  const { result } = renderHook(useChatRoom);
  event("connect");
  act(() => result.current.join("nick", "member"));
  socket.connected = false;
  act(() => latest().ack(null, { ok: true }));
  expect(result.current.membership).toBe("joining");
  expect(result.current.canSend).toBe(false);
});
it("does not run a success callback after the socket closes without a delivered event", () => {
  const { result } = ready();
  const success = vi.fn();
  act(() => result.current.send("pending", success));
  socket.connected = false;
  act(() => latest().ack(null, { ok: true, messageId: "late" }));
  expect(success).not.toHaveBeenCalled();
});
it("does not invoke the factory while rerendering the same mounted hook", () => {
  const view = ready();
  const count = vi.mocked(createChatSocket).mock.calls.length;
  view.rerender();
  expect(createChatSocket).toHaveBeenCalledTimes(count);
});
it("keeps the submitted profile while waiting, retries joining and clears errors at request boundaries", () => {
  const { result } = renderHook(useChatRoom);
  act(() => result.current.join("  nick  ", "host"));
  expect(result.current.profile).toEqual({
    nickname: "nick",
    identity: "host",
  });
  expect(result.current.membership).toBe("waiting");
  event("connect");
  expect(result.current.membership).toBe("joining");
  act(() =>
    latest().ack(null, {
      ok: false,
      error: { code: "DENIED", message: "join denied" },
    }),
  );
  expect(result.current.membership).toBe("error");
  expect(result.current.error).toBe("join denied");
  act(() => result.current.join("new nick", "member"));
  expect(result.current.error).toBeNull();
  act(() => latest().ack(null, { ok: true }));
  event("message:new", { bad: true });
  expect(result.current.error).toBe("收到無法辨識的訊息，已略過。");
  event("disconnect");
  event("connect");
  expect(result.current.error).toBeNull();
  act(() => latest().ack(null, { ok: true }));
  const success = vi.fn();
  act(() => result.current.send("bad send", success));
  act(() => latest().ack(null, { ok: true }));
  expect(result.current.error).toBe("無法確認傳送結果，內容已保留。");
  act(() => result.current.send("retry send", success));
  expect(result.current.error).toBeNull();
  act(() => latest().ack(null, { ok: true, messageId: "valid" }));
  expect(success).toHaveBeenCalledOnce();
  expect(result.current.isSending).toBe(false);
});
it("stays safe without a configured socket even after profile submission", () => {
  vi.mocked(createChatSocket).mockReturnValue(null);
  const { result } = renderHook(useChatRoom);
  act(() => result.current.join(" ", "member"));
  expect(result.current.error).toBe("請填寫暱稱後再加入聊天室。");
  act(() => result.current.join("nick", "member"));
  expect(result.current.error).toBeNull();
  expect(result.current.membership).toBe("waiting");
  expect(result.current.canSend).toBe(false);
  const success = vi.fn();
  act(() => result.current.send("offline", success));
  expect(success).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
});
it("blocks sends during rejoin even when the transport is already connected", () => {
  const { result } = ready();
  event("disconnect");
  event("connect");
  const success = vi.fn();
  act(() => result.current.send("too early", success));
  expect(requests.filter((r) => r.name === "message:send")).toHaveLength(0);
  act(() => latest().ack(null, { ok: true }));
  act(() => result.current.send("joined", success));
  expect(requests.filter((r) => r.name === "message:send")).toHaveLength(1);
});
it("blocks send on a closed transport and ignores connect events until it is open", () => {
  const { result } = ready();
  socket.connected = false;
  const success = vi.fn();
  act(() => result.current.send("closed", success));
  expect(requests.filter((r) => r.name === "message:send")).toHaveLength(0);
  act(() => handlers.get("connect")?.forEach((handler) => handler()));
  expect(requests.filter((r) => r.name === "room:join")).toHaveLength(1);
});
it("invalidates the old ack even if the transport reopens before the new connect event", () => {
  const { result } = ready();
  const success = vi.fn();
  act(() => result.current.send("old session", success));
  const old = latest();
  event("disconnect");
  socket.connected = true;
  act(() => old.ack(null, { ok: true, messageId: "stale" }));
  expect(success).not.toHaveBeenCalled();
  expect(result.current.isSending).toBe(false);
  act(() => result.current.send("not rejoined", success));
  expect(requests.filter((r) => r.name === "message:send")).toHaveLength(1);
});
it("does not expose canSend while the transport reports a connection error", () => {
  const { result } = ready();
  event("connect_error", new Error("transport failed"));
  expect(result.current.connection).toBe("error");
  expect(result.current.canSend).toBe(false);
});
