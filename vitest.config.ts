import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { env: { MOCK_LATENCY_MS: "0", SQUADORDER_DB_PATH: ":memory:" } },
});
