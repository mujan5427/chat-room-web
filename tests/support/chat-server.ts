/** Loopback-only fixture. Never imported by application code. */
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { Server } from "socket.io";

type Mode = "success" | "reject" | "delay" | "omit" | "malformed";
export type Faults = {
  join: Mode;
  send: Mode;
  error: string;
  offline: boolean;
  broadcast: boolean;
};
type Ack = (value: unknown) => void;
export async function startChatServer(port = 0) {
  const defaults: Faults = {
    join: "success",
    send: "success",
    error: "請稍後重試",
    offline: false,
    broadcast: true,
  };
  const faults = { ...defaults };
  const pending: (() => void)[] = [];
  const requests: { event: string; payload: unknown; transport: string }[] = [];
  let sequence = 0;
  const http = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.end("ok");
      return;
    }
    // This HTTP control plane exists only in the loopback test process.
    if (req.url !== "/__control") {
      res.writeHead(404).end();
      return;
    }
    if (req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          requests,
          connected: io.engine.clientsCount,
          pending: pending.length,
        }),
      );
      return;
    }
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      try {
        const command = JSON.parse(body) as {
          reset?: boolean;
          faults?: Partial<Faults>;
          release?: boolean;
          messages?: unknown[];
        };
        if (command.reset) {
          Object.assign(faults, defaults);
          requests.length = 0;
          pending.length = 0;
        }
        Object.assign(faults, command.faults);
        if (faults.offline)
          for (const client of io.sockets.sockets.values()) client.conn.close();
        if (command.release) pending.splice(0).forEach((reply) => reply());
        command.messages?.forEach((message) =>
          io.to("room-123").emit("message:new", message),
        );
        res.end("ok");
      } catch {
        res.writeHead(400).end("Invalid test command");
      }
    });
  });
  const io = new Server<
    {
      "room:join": (
        payload: { nickname: string; identity: string },
        ack: Ack,
      ) => void;
      "message:send": (payload: { content: string }, ack: Ack) => void;
    },
    { "message:new": (message: unknown) => void },
    Record<string, never>,
    { profile?: { nickname: string; identity: string } }
  >(http, {
    transports: ["websocket"],
    cors: { origin: true },
    allowRequest: (_req, callback) => callback(null, !faults.offline),
  });
  function respond(mode: Mode, ack: Ack, success: () => void) {
    if (mode === "omit") return;
    if (mode === "reject") {
      ack({
        ok: false,
        error: { code: "TEST_REJECTED", message: faults.error },
      });
      return;
    }
    if (mode === "malformed") {
      ack({ unexpected: true });
      return;
    }
    if (mode === "delay") {
      pending.push(success);
      return;
    }
    success();
  }
  io.on("connection", (socket) => {
    socket.on(
      "room:join",
      (payload: { nickname: string; identity: string }, ack: Ack) => {
        requests.push({
          event: "room:join",
          payload,
          transport: socket.conn.transport.name,
        });
        respond(faults.join, ack, () => {
          if (!socket.connected) return;
          socket.data.profile = payload;
          void socket.join("room-123");
          ack({ ok: true });
        });
      },
    );
    socket.on("message:send", (payload: { content: string }, ack: Ack) => {
      requests.push({
        event: "message:send",
        payload,
        transport: socket.conn.transport.name,
      });
      respond(faults.send, ack, () => {
        if (!socket.connected) return;
        if (!socket.data.profile) {
          ack({
            ok: false,
            error: { code: "ROOM_NOT_JOINED", message: "Join first" },
          });
          return;
        }
        const messageId = `test-${++sequence}`;
        ack({ ok: true, messageId });
        if (faults.broadcast)
          io.to("room-123").emit("message:new", {
            messageId,
            roomId: "room-123",
            content: payload.content,
            createdAt: new Date().toISOString(),
            sender: socket.data.profile as unknown,
          });
      });
    });
  });
  await new Promise<void>((resolve) => http.listen(port, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string")
    throw new Error("Fixture did not bind a TCP port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    io,
    faults,
    pending,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        void io.close(() => resolve());
      }),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.env.CHAT_TEST_SERVER !== "1")
    throw new Error(
      "Set CHAT_TEST_SERVER=1 to start the fault-injection fixture",
    );
  const fixture = await startChatServer(4100);
  console.log(`Test fixture listening at ${fixture.url}`);
  process.on("SIGTERM", () => {
    void fixture.close().then(() => process.exit(0));
  });
}
