import { describe, expect, it } from "vitest";
import { publicEnvSchema } from "./env-schema";

describe("public environment", () => {
  it("allows a standalone frontend without backend configuration", () => {
    expect(publicEnvSchema.parse({})).toEqual({});
    expect(publicEnvSchema.parse({ NEXT_PUBLIC_SOCKET_URL: "" }).NEXT_PUBLIC_SOCKET_URL).toBeUndefined();
  });

  it("accepts independently deployed HTTP and HTTPS servers", () => {
    const config = {
      NEXT_PUBLIC_API_URL: "https://api.example.com/v1",
      NEXT_PUBLIC_SOCKET_URL: "http://localhost:3001",
    };
    expect(publicEnvSchema.parse(config)).toEqual(config);
  });

  it.each(["not-a-url", "/api", "ftp://example.com", "ws://localhost:3001"])(
    "rejects an invalid backend URL: %s", (url) => {
      expect(publicEnvSchema.safeParse({ NEXT_PUBLIC_API_URL: url }).success).toBe(false);
      expect(publicEnvSchema.safeParse({ NEXT_PUBLIC_SOCKET_URL: url }).success).toBe(false);
    },
  );
});
