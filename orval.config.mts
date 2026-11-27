import { defineConfig } from "orval";

const input = "https://chat-room-api-f4vb.onrender.com/docs-json";

export default defineConfig({
  client: {
    input,
    output: {
      target: "src/generated/api/client.ts",
      schemas: "src/generated/api/models",
      client: "react-query",
      httpClient: "axios",
      override: {
        mutator: { path: "src/lib/http.ts", name: "apiRequest" },
      },
    },
  },
  schemas: {
    input,
    output: {
      target: "src/generated/api/schemas.ts",
      client: "zod",
      override: { zod: { version: 4 } },
    },
  },
});
