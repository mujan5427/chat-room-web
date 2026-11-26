"use client";

import { io } from "socket.io-client";
import { env } from "@/lib/env";

/** Each consumer owns its connection and must disconnect it on cleanup. */
export function createChatSocket() {
  const url = env.NEXT_PUBLIC_SOCKET_URL;
  if (!url) return null;
  return io(url, { autoConnect: false, forceNew: true, transports: ["websocket"] });
}
