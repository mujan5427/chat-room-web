"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  addMessage,
  joinAckSchema,
  messageSchema,
  profileSchema,
  sendAckSchema,
  type ChatMessage,
  type ChatProfile,
} from "@/lib/chat-protocol";
import { useChatSocket } from "./use-chat-socket";

type Membership = "idle" | "waiting" | "joining" | "joined" | "error";
const ACK_TIMEOUT = 10_000;

export function useChatRoom() {
  const connection = useChatSocket();
  const { socket } = connection;
  const [profile, setProfile] = useState<ChatProfile | null>(null);
  const savedProfile = useRef<ChatProfile | null>(null);
  const generation = useRef(0);
  const sending = useRef(false);
  const joined = useRef(false);
  const [membership, setMembership] = useState<Membership>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const invalidateSession = useCallback(() => {
    ++generation.current;
    joined.current = false;
    sending.current = false;
  }, []);

  const requestJoin = useCallback(
    (nextProfile: ChatProfile) => {
      if (!socket?.connected) return;
      const attempt = ++generation.current;
      joined.current = false;
      sending.current = false;
      setIsSending(false);
      setMembership("joining");
      setError(null);
      socket
        .timeout(ACK_TIMEOUT)
        .emit("room:join", nextProfile, (cause: Error | null, raw: unknown) => {
          if (attempt !== generation.current || !socket.connected) return;
          const ack = joinAckSchema.safeParse(raw);
          if (cause || !ack.success || !ack.data.ok) {
            setMembership("error");
            setError(
              cause
                ? "加入聊天室逾時，請再試一次。"
                : ack.success && !ack.data.ok
                  ? ack.data.error.message
                  : "無法確認加入結果，請再試一次。",
            );
            return;
          }
          joined.current = true;
          setMembership("joined");
        });
    },
    [socket],
  );

  useEffect(() => {
    if (!socket) return;
    const onConnect = () => {
      if (savedProfile.current) requestJoin(savedProfile.current);
    };
    const onDisconnect = () => {
      invalidateSession();
      setIsSending(false);
      setMembership(savedProfile.current ? "waiting" : "idle");
    };
    const onMessage = (raw: unknown) => {
      if (!savedProfile.current) return;
      const message = messageSchema.safeParse(raw);
      if (!message.success) {
        setError("收到無法辨識的訊息，已略過。");
        return;
      }
      setMessages((current) => addMessage(current, message.data));
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("message:new", onMessage);
    return () => {
      invalidateSession();
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("message:new", onMessage);
    };
  }, [socket, requestJoin, invalidateSession]);

  function join(nickname: string, identity: ChatProfile["identity"]) {
    const result = profileSchema.safeParse({ nickname, identity });
    if (!result.success) {
      setError("請填寫暱稱後再加入聊天室。");
      return;
    }
    savedProfile.current = result.data;
    setProfile(result.data);
    setError(null);
    if (socket?.connected) requestJoin(result.data);
    else setMembership("waiting");
  }

  const canSend = connection.status === "connected" && membership === "joined";
  function send(content: string, onSuccess: () => void) {
    if (
      !socket?.connected ||
      !joined.current ||
      sending.current ||
      !content.trim()
    )
      return;
    const attempt = generation.current;
    sending.current = true;
    setIsSending(true);
    setError(null);
    socket
      .timeout(ACK_TIMEOUT)
      .emit(
        "message:send",
        { content },
        (cause: Error | null, raw: unknown) => {
          if (attempt !== generation.current || !socket.connected) return;
          sending.current = false;
          setIsSending(false);
          const ack = sendAckSchema.safeParse(raw);
          if (cause || !ack.success || !ack.data.ok) {
            setError(
              cause
                ? "傳送逾時，內容已保留，請重試。"
                : ack.success && !ack.data.ok
                  ? ack.data.error.message
                  : "無法確認傳送結果，內容已保留。",
            );
            return;
          }
          onSuccess();
        },
      );
  }
  return {
    connection: connection.status,
    connectionError: connection.error,
    profile,
    membership,
    messages,
    error,
    isSending,
    canSend,
    join,
    send,
  };
}
