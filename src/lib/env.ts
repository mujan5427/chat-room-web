import { publicEnvSchema } from "@/lib/env-schema";

// Explicit property access lets Next.js inline public variables in the browser.
export const env = publicEnvSchema.parse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL,
});
