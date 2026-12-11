import { randomInt } from "node:crypto";

/**
 * The setup token's format, without database access, so instrumentation.ts can print it at startup.
 * See src/lib/server/setup-token.ts for how it's checked.
 */

// No 0/O, 1/I/L, so it's easy to read off a terminal.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function newToken() {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${part()}-${part()}-${part()}`;
}

/** "7kq2 xr9m-4ftb" and "7KQ2XR9M4FTB" both count as "7KQ2-XR9M-4FTB". */
export function normalizeToken(input: string) {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return raw.length === 12 ? `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}` : raw;
}

export function setupBanner(token: string, url: string) {
  const line = "─".repeat(52);
  return [
    "",
    line,
    "  Ductmap isn't set up yet.",
    `  Open ${url}/setup and enter this setup token:`,
    "",
    `      ${token}`,
    "",
    "  A new token is printed each time the app starts, until setup is done.",
    line,
    "",
  ].join("\n");
}
