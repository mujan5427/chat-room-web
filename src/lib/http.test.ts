import { afterEach, expect, it, vi } from "vitest";
import { http } from "./http";
import { echoControllerEcho } from "@/generated/api/client";
import { EchoControllerEchoResponse } from "@/generated/api/schemas";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { apiRequest } from "./http";
import { ApiResponseValidationError } from "./api-response";

afterEach(() => vi.restoreAllMocks());

it("sends generated operations through the shared client and returns the response body", async () => {
  const body = { message: "hello" };
  const request = vi.spyOn(http, "request").mockResolvedValue({ data: body, status: 201 });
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

it.each([
  ["GET", "/", { name: "chat-room-api", docs: "/docs", asyncApi: "/asyncapi" }],
  ["GET", "/health", { status: "ok", version: "abc123" }],
  ["POST", "/echo", { message: "hello" }],
  ["POST", "/message-jobs", { ok: true, jobId: "job" }],
  ["POST", "/message-jobs/job/stop", { ok: true, jobId: "job", stopped: true }],
  ["POST", "/message-jobs/stop-all", { ok: true, stoppedCount: 0 }],
])("validates %s %s against its generated response schema", async (method, url, data) => {
  const request = vi.spyOn(http, "request").mockResolvedValue({ status: 200, data });
  await expect(apiRequest({ method, url })).resolves.toEqual(data);
  request.mockResolvedValue({ status: 200, data: {} });
  await expect(apiRequest({ method, url })).rejects.toBeInstanceOf(ApiResponseValidationError);
});

it("surfaces malformed responses through React Query without publishing invalid data", async () => {
  vi.spyOn(http, "request").mockResolvedValue({ status: 201, data: { message: 42 } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const observer = new QueryObserver(client, {
    queryKey: ["echo"], queryFn: () => echoControllerEcho({ message: "hello" }),
  });
  try {
    const result = await observer.refetch();
    expect(result.status).toBe("error");
    expect(result.data).toBeUndefined();
    expect(result.error).toBeInstanceOf(ApiResponseValidationError);
    expect((result.error as ApiResponseValidationError).validationError?.issues[0]?.path).toEqual(["message"]);
    expect(client.getQueryData(["echo"])).toBeUndefined();
  } finally {
    observer.destroy();
    client.clear();
  }
});

it.each([204, 205])("skips body validation for HTTP %s", async (status) => {
  vi.spyOn(http, "request").mockResolvedValue({ status, data: undefined });
  await expect(apiRequest({ method: "POST", url: "/echo" })).resolves.toBeUndefined();
});

it("rejects missing bodies for endpoints that require one", async () => {
  vi.spyOn(http, "request").mockResolvedValue({ status: 201, data: undefined });
  await expect(echoControllerEcho({ message: "hello" })).rejects.toBeInstanceOf(ApiResponseValidationError);
});
