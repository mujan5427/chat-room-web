// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChatSocket } from "@/lib/socket";
import { useChatSocket } from "./use-chat-socket";

vi.mock("@/lib/socket", () => ({ createChatSocket: vi.fn() }));
afterEach(cleanup);

function fakeSocket() {
  const listeners = new Map<string, (...args: never[]) => void>();
  const managerListeners = new Map<string, () => void>();
  const socket = {
    on: vi.fn((event: string, handler: (...args: never[]) => void) => listeners.set(event, handler)),
    off: vi.fn((event: string) => listeners.delete(event)),
    connect: vi.fn(),
    disconnect: vi.fn(),
    io: {
      on: vi.fn((event: string, handler: () => void) => managerListeners.set(event, handler)),
      off: vi.fn((event: string) => managerListeners.delete(event)),
    },
  };
  vi.mocked(createChatSocket).mockReturnValue(socket as unknown as NonNullable<ReturnType<typeof createChatSocket>>);
  return { socket, listeners, managerListeners };
}

describe("chat socket lifecycle", () => {
  it("stays disabled without a configured server", () => {
    vi.mocked(createChatSocket).mockReturnValue(null);
    const { result } = renderHook(useChatSocket);
    expect(result.current).toEqual({ socket: null, status: "disabled", error: null });
  });

  it("reports errors, reconnects, and releases its listeners on unmount", () => {
    const { socket, listeners, managerListeners } = fakeSocket();
    const { result, unmount } = renderHook(useChatSocket);
    expect(result.current.status).toBe("connecting");
    expect(socket.connect).toHaveBeenCalledOnce();
    act(() => listeners.get("connect_error")?.(new Error("unavailable") as never));
    expect(result.current.error).toBe("unavailable");
    expect(result.current.status).toBe("error");
    act(() => managerListeners.get("reconnect_attempt")?.());
    expect(result.current.status).toBe("connecting");
    act(() => listeners.get("connect")?.());
    expect(result.current.status).toBe("connected");
    expect(result.current.error).toBeNull();
    act(() => listeners.get("disconnect")?.());
    expect(result.current.status).toBe("disconnected");
    unmount();
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect(listeners.size).toBe(0);
    expect(managerListeners.size).toBe(0);
  });

  it("can reconnect after React Strict Mode effect cleanup", () => {
    const { socket, listeners, managerListeners } = fakeSocket();
    const { unmount } = renderHook(useChatSocket, { wrapper: StrictMode });
    expect(socket.connect).toHaveBeenCalledTimes(2);
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect(listeners.size).toBe(3);
    unmount();
    expect(socket.disconnect).toHaveBeenCalledTimes(2);
    expect(listeners.size).toBe(0);
    expect(managerListeners.size).toBe(0);
  });
});
