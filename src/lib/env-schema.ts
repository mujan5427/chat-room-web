import { z } from "zod";

const optionalHttpUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.url({ protocol: /^https?$/ }).optional(),
);

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: optionalHttpUrl,
  NEXT_PUBLIC_SOCKET_URL: optionalHttpUrl,
});
