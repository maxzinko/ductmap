import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./test/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    // @material/material-color-utilities ships ESM with extensionless imports, which Node's resolver rejects.
    // Inlining lets Vite resolve them, as Next's bundler does.
    server: { deps: { inline: ["@material/material-color-utilities"] } },
  },
});
