// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { Socket } from "socket.io-client";
import { startChatServer } from "./support/chat-server";
import {
  joinAckSchema,
  messageSchema,
  sendAckSchema,
} from "../src/lib/chat-protocol";

let fixture: Awaited<ReturnType<typeof startChatServer>> | undefined;
let client: Socket | null = null;
afterEach(async () => {
  client?.disconnect();
  await fixture?.close();
  vi.unstubAllEnvs();
  vi.resetModules();
});
async function connect() {
  fixture = await startChatServer();
  vi.stubEnv("NEXT_PUBLIC_SOCKET_URL", fixture.url);
  vi.resetModules();
  const { createChatSocket } = await import("../src/lib/socket");
  client = createChatSocket();
  if (!client) throw new Error("No configured client");
  const socket = client;
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
    socket.connect();
  });
  return socket;
}
function ack(socket: Socket, event: string, payload: unknown, timeout = 1000) {
  return socket
    .timeout(timeout)
    .emitWithAck(event, payload) as Promise<unknown>;
}
it("uses the actual factory for websocket handshake, event payloads, ack and broadcast", async () => {
  const socket = await connect();
  expect(socket.io.engine.transport.name).toBe("websocket");
  const profile = { nickname: "范范", identity: "host" };
  expect(joinAckSchema.parse(await ack(socket, "room:join", profile))).toEqual({
    ok: true,
  });
  const broadcast = new Promise<unknown>((resolve) =>
    socket.once("message:new", resolve),
  );
  const sent = sendAckSchema.parse(
    await ack(socket, "message:send", { content: "wire message" }),
  );
  const message = messageSchema.parse(await broadcast);
  expect(message).toMatchObject({
    content: "wire message",
    sender: profile,
    roomId: "room-123",
  });
  expect(sent).toEqual({ ok: true, messageId: message.messageId });
  expect(fixture?.requests).toEqual([
    { event: "room:join", payload: profile, transport: "websocket" },
    {
      event: "message:send",
      payload: { content: "wire message" },
      transport: "websocket",
    },
  ]);
  socket.disconnect();
  await vi.waitFor(() => expect(fixture?.io.engine.clientsCount).toBe(0));
});
it("observes a real ack timeout, rejects malformed replies and reconnects with a new session", async () => {
  const socket = await connect();
  if (!fixture) throw new Error("Fixture unavailable");
  fixture.faults.join = "omit";
  await expect(
    ack(socket, "room:join", { nickname: "x", identity: "member" }, 50),
  ).rejects.toThrow("timed out");
  fixture.faults.join = "malformed";
  expect(
    joinAckSchema.safeParse(await ack(socket, "room:join", {})).success,
  ).toBe(false);
  fixture.faults.join = "success";
  const oldId = socket.id;
  const reconnection = new Promise<void>((resolve) =>
    socket.once("connect", resolve),
  );
  fixture.io.sockets.sockets.forEach((serverSocket) =>
    serverSocket.conn.close(),
  );
  await reconnection;
  expect(socket.id).not.toBe(oldId);
  expect(socket.io.engine.transport.name).toBe("websocket");
  expect(
    await ack(socket, "room:join", { nickname: "x", identity: "member" }),
  ).toEqual({ ok: true });
}, 10000);
