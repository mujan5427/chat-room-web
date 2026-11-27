import axios, { type AxiosRequestConfig } from "axios";
import { env } from "@/lib/env";

export const http = axios.create({
  baseURL: env.NEXT_PUBLIC_API_URL ?? "/api",
  timeout: 15_000,
  headers: { Accept: "application/json" },
});

export async function apiRequest<T>(
  config: AxiosRequestConfig,
  options?: AxiosRequestConfig,
): Promise<T> {
  const response = await http.request<T>({ ...config, ...options });
  return response.data;
}
