import axios from "axios";
import { env } from "@/lib/env";

export const http = axios.create({
  baseURL: env.NEXT_PUBLIC_API_URL ?? "/api",
  timeout: 15_000,
  headers: { Accept: "application/json" },
});
