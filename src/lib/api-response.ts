import type { ZodError, ZodType } from "zod";
import {
  AppControllerGetRootResponse,
  EchoControllerEchoResponse,
  HealthControllerGetHealthResponse,
  MessageJobsControllerStartResponse,
  MessageJobsControllerStopResponse,
  MessageJobsControllerStopAllResponse,
} from "@/generated/api/schemas";

const responses: ReadonlyArray<{ method: string; path: RegExp; schema: ZodType }> = [
  { method: "GET", path: /^\/$/, schema: AppControllerGetRootResponse },
  { method: "POST", path: /^\/echo$/, schema: EchoControllerEchoResponse },
  { method: "GET", path: /^\/health$/, schema: HealthControllerGetHealthResponse },
  { method: "POST", path: /^\/message-jobs$/, schema: MessageJobsControllerStartResponse },
  { method: "POST", path: /^\/message-jobs\/[^/]+\/stop$/, schema: MessageJobsControllerStopResponse },
  { method: "POST", path: /^\/message-jobs\/stop-all$/, schema: MessageJobsControllerStopAllResponse },
];

export class ApiResponseValidationError extends Error {
  constructor(
    readonly method: string,
    readonly url: string,
    readonly status: number,
    readonly validationError?: ZodError,
  ) {
    super(`Invalid REST response for ${method} ${url} (HTTP ${status})`, {
      cause: validationError,
    });
    this.name = "ApiResponseValidationError";
  }
}

export function validateApiResponse(method: string, url: string, status: number, data: unknown) {
  const verb = method.toUpperCase();
  if (verb === "HEAD" || status === 204 || status === 205 || status === 304) return data;

  const path = url.split(/[?#]/, 1)[0];
  const schema = responses.find((response) => response.method === verb && response.path.test(path ?? ""))?.schema;
  if (!schema) throw new ApiResponseValidationError(verb, url, status);

  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ApiResponseValidationError(verb, url, status, result.error);
  }
  return result.data;
}
