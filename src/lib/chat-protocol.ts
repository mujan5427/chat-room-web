import { z } from "zod";

export const identitySchema = z.enum(["host", "member"]);
export const profileSchema = z.object({
  nickname: z.string().trim().min(1),
  identity: identitySchema,
});
const failureSchema = z.object({
  ok: z.literal(false),
  error: z.object({ code: z.string(), message: z.string() }),
});
export const joinAckSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  failureSchema,
]);
export const sendAckSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), messageId: z.string().min(1) }),
  failureSchema,
]);
export const messageSchema = z.object({
  messageId: z.string().min(1),
  roomId: z.string().min(1),
  content: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  sender: profileSchema,
});
export type ChatProfile = z.infer<typeof profileSchema>;
export type ChatMessage = z.infer<typeof messageSchema>;

export function addMessage(
  messages: ChatMessage[],
  incoming: ChatMessage,
): ChatMessage[] {
  if (messages.some((message) => message.messageId === incoming.messageId))
    return messages;
  return [...messages, incoming].sort((a, b) => {
    const time = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return (
      time ||
      (a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0)
    );
  });
}
