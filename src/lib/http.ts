import axios, { type AxiosRequestConfig } from "axios";
import { env } from "@/lib/env";
import { validateApiResponse } from "./api-response";

export const http = axios.create({
  baseURL: env.NEXT_PUBLIC_API_URL ?? "/api",
  timeout: 15_000,
  headers: { Accept: "application/json" },
});

export async function apiRequest<T>(
  config: AxiosRequestConfig,
  options?: AxiosRequestConfig,
): Promise<T> {
  const request = { ...config, ...options };
  const response = await http.request<unknown>(request);
  return validateApiResponse(request.method ?? "GET", request.url ?? "", response.status, response.data) as T;
}
