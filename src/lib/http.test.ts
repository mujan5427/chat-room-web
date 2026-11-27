import { afterEach, expect, it, vi } from "vitest";
import { http } from "./http";
import { echoControllerEcho } from "@/generated/api/client";
import { EchoControllerEchoResponse } from "@/generated/api/schemas";

afterEach(() => vi.restoreAllMocks());

it("sends generated operations through the shared client and returns the response body", async () => {
  const body = { message: "hello" };
  const request = vi.spyOn(http, "request").mockResolvedValue({ data: body });
  const signal = new AbortController().signal;
  const response = await echoControllerEcho(body, { timeout: 1234 }, signal);

  expect(request).toHaveBeenCalledWith({
    url: "/echo", method: "POST", data: body,
    headers: { "Content-Type": "application/json" }, signal, timeout: 1234,
  });
  expect(EchoControllerEchoResponse.parse(response)).toEqual(body);
});

it("propagates request failures from generated operations", async () => {
  const error = new Error("Request failed");
  vi.spyOn(http, "request").mockRejectedValue(error);
  await expect(echoControllerEcho({ message: "hello" })).rejects.toBe(error);
});
