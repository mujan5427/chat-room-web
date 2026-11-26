import { afterEach, expect, it, vi } from "vitest";

vi.mock("socket.io-client", () => ({ io: vi.fn(() => ({ connect: vi.fn() })) }));
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it("does not connect to the Vercel origin when no socket URL is supplied", async () => {
  vi.stubEnv("NEXT_PUBLIC_SOCKET_URL", "");
  const { createChatSocket } = await import("./socket");
  const { io } = await import("socket.io-client");
  expect(createChatSocket()).toBeNull();
  expect(io).not.toHaveBeenCalled();
});

it("creates an owned websocket-only connection without automatically opening it", async () => {
  vi.stubEnv("NEXT_PUBLIC_SOCKET_URL", "https://socket.example.com");
  const { createChatSocket } = await import("./socket");
  const { io } = await import("socket.io-client");
  expect(createChatSocket()).not.toBeNull();
  expect(io).toHaveBeenCalledWith("https://socket.example.com", {
    autoConnect: false,
    forceNew: true,
    transports: ["websocket"],
  });
});
