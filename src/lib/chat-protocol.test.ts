import { describe, expect, it } from "vitest";
import {
  addMessage,
  identitySchema,
  joinAckSchema,
  messageSchema,
  profileSchema,
  sendAckSchema,
  type ChatMessage,
} from "./chat-protocol";

export const sample = (
  id = "a",
  createdAt = "2026-11-25T08:00:00Z",
): ChatMessage => ({
  messageId: id,
  roomId: "room-123",
  content: "你好\n<script>literal</script>",
  createdAt,
  sender: { nickname: "范范", identity: "member" },
});

describe("chat wire contract", () => {
  it("trims nicknames, permits both identities and imposes no invented length limits", () => {
    expect(
      profileSchema.parse({ nickname: "  范范  ", identity: "host" }),
    ).toEqual({ nickname: "范范", identity: "host" });
    expect(
      profileSchema.parse({ nickname: "a".repeat(10000), identity: "member" })
        .nickname,
    ).toHaveLength(10000);
    expect(identitySchema.options).toEqual(["host", "member"]);
  });
  it.each(["", "   ", null, 1, undefined])(
    "rejects empty or non-string nicknames: %s",
    (nickname) => {
      expect(
        profileSchema.safeParse({ nickname, identity: "member" }).success,
      ).toBe(false);
    },
  );
  it.each(["admin", "", null, undefined])(
    "rejects unsupported identities: %s",
    (identity) => {
      expect(
        profileSchema.safeParse({ nickname: "valid", identity }).success,
      ).toBe(false);
    },
  );
  it("accepts success/failure acknowledgments with exact required fields", () => {
    expect(joinAckSchema.parse({ ok: true })).toEqual({ ok: true });
    expect(sendAckSchema.parse({ ok: true, messageId: "id" })).toEqual({
      ok: true,
      messageId: "id",
    });
    const failure = {
      ok: false,
      error: { code: "REJECTED", message: "請重試" },
    };
    expect(joinAckSchema.parse(failure)).toEqual(failure);
    expect(sendAckSchema.parse(failure)).toEqual(failure);
  });
  it.each([
    null,
    {},
    { ok: "true" },
    { ok: false },
    { ok: false, error: { code: 1, message: "error" } },
    { ok: false, error: { code: "bad" } },
  ])("rejects malformed acknowledgments: %j", (raw) => {
    expect(joinAckSchema.safeParse(raw).success).toBe(false);
    expect(sendAckSchema.safeParse(raw).success).toBe(false);
  });
  it.each([undefined, "", 3])(
    "requires a nonempty string send messageId: %s",
    (messageId) => {
      expect(sendAckSchema.safeParse({ ok: true, messageId }).success).toBe(
        false,
      );
    },
  );
  it("accepts full broadcasts including timezone offsets, empty and long content", () => {
    expect(messageSchema.parse(sample())).toEqual(sample());
    expect(messageSchema.safeParse({ ...sample(), content: "" }).success).toBe(
      true,
    );
    expect(
      messageSchema.safeParse({
        ...sample(),
        content: "a".repeat(10000),
        createdAt: "2026-11-25T16:00:00+08:00",
      }).success,
    ).toBe(true);
  });
  it.each([
    { messageId: "" },
    { roomId: "" },
    { content: 4 },
    { createdAt: "yesterday" },
    { createdAt: "2026-11-25T08:00:00" },
    { sender: { nickname: " ", identity: "host" } },
    { sender: { nickname: "x", identity: "admin" } },
  ])("rejects invalid broadcasts: %j", (patch) => {
    expect(messageSchema.safeParse({ ...sample(), ...patch }).success).toBe(
      false,
    );
  });
});

describe("broadcast ordering and deduplication", () => {
  it("sorts ascending time then id without mutating previous state", () => {
    const before = [sample("z", "2026-11-25T09:00:00Z")];
    const sorted = [sample("b"), sample("a"), sample("c")].reduce(
      addMessage,
      before,
    );
    expect(sorted.map((m) => m.messageId)).toEqual(["a", "b", "c", "z"]);
    expect(before.map((m) => m.messageId)).toEqual(["z"]);
    expect(
      addMessage([], sample("offset", "2026-11-25T17:00:00+08:00"))[0]
        ?.messageId,
    ).toBe("offset");
  });
  it("keeps the first broadcast for an existing id even if the replay changed", () => {
    const before = [sample()];
    expect(
      addMessage(before, {
        ...sample(),
        content: "replay",
        createdAt: "2026-11-25T09:00:00Z",
      }),
    ).toBe(before);
    expect(before[0]?.content).toBe(sample().content);
  });
  it("compares timestamps as instants rather than lexical strings", () => {
    expect(
      addMessage(
        [sample("later", "2026-11-25T09:00:00Z")],
        sample("earlier", "2026-11-25T16:00:00+08:00"),
      ).map((m) => m.messageId),
    ).toEqual(["earlier", "later"]);
  });
});
it("orders increasing ids at an equal timestamp as well as reverse arrival", () => {
  expect(
    addMessage([sample("a")], sample("b")).map((m) => m.messageId),
  ).toEqual(["a", "b"]);
});
