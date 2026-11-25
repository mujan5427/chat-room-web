"use client";

import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { createChatSocket } from "@/lib/socket";

type ConnectionStatus = "disabled" | "connecting" | "connected" | "disconnected" | "error";

/** Mount once in the chat feature and share the socket with room children. */
export function useChatSocket() {
  const [socket] = useState(createChatSocket);
  const [connection, setConnection] = useState<{
    socket: Socket | null;
    status: ConnectionStatus;
    error: string | null;
  }>({ socket, status: socket ? "connecting" : "disabled", error: null });

  useEffect(() => {
    if (!socket) return;

    const onConnect = () => setConnection({ socket, status: "connected", error: null });
    const onDisconnect = () => setConnection({ socket, status: "disconnected", error: null });
    const onError = (cause: Error) => setConnection({ socket, status: "error", error: cause.message });
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onError);
    // State changes are driven by socket events, including reconnection attempts.
    const onConnecting = () => setConnection({ socket, status: "connecting", error: null });
    socket.io.on("reconnect_attempt", onConnecting);
    socket.connect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onError);
      socket.io.off("reconnect_attempt", onConnecting);
      socket.disconnect();
    };
  }, [socket]);

  return connection;
}
