import "server-only";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { bearerToken } from "../agent-keys";
import { authenticate, countUse, type Principal } from "../agents";
import { appUrl, mode } from "../instance";
import { LIMITS } from "../limits";
import { clientIp, hit, recent } from "../rate-limit";
import { buildServer } from "./tools";

/**
 * The MCP server at /api/mcp (src/app/api/mcp/route.ts): Streamable HTTP, stateless, so it runs the same on a
 * serverless function and on the self-hosted Node server. Every request carries `Authorization: Bearer <key>`;
 * the key is checked (src/lib/server/agents.ts) and counted against its per-minute limit before the MCP SDK sees
 * the request, and the SDK builds a fresh server bound to that key's board.
 *
 * It answers both protocol eras: 2025 clients through the SDK's stateless fallback, 2026-07-28 clients natively.
 *
 * In the cloud it lives on the app's host only (ductmap.com), like sign-in: src/proxy.ts sends a 404 on a board's
 * host, and this checks again.
 */

const mcp = createMcpHandler(
  ({ authInfo }) => {
    const p = authInfo?.extra?.principal as Principal | undefined;
    // Only handleMcp() calls the SDK, always with a checked key.
    if (!p) throw new Error("MCP request without a checked key");
    return buildServer(p);
  },
  {
    // The tools send no progress, so the default ("auto") answers each request with one JSON body.
    maxRequestBodySize: 1024 * 1024,
    // Never the request itself: its headers hold the key.
    onerror: (error) => console.error("[ductmap] MCP request failed:", error.message),
  },
);

/** Wrong keys from one address before it has to wait: enough for typos, too few to guess with. */
const FAILURES = LIMITS.agentAuthFailures;

function refuse(status: number, message: string, headers: Record<string, string> = {}) {
  return Response.json({ jsonrpc: "2.0", error: { code: status === 429 ? -32029 : -32001, message }, id: null }, { status, headers });
}

const hostOf = (request: Request) => (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim().toLowerCase();

export async function handleMcp(request: Request): Promise<Response> {
  if (mode() === "cloud" && hostOf(request) !== new URL(appUrl()).host.toLowerCase()) return new Response(null, { status: 404 });
  // MCP over HTTP must check Origin: assistants send none, a web page sends its own. Only this app's origin may.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(appUrl()).origin) return refuse(403, "Requests from web pages on other sites aren’t allowed.");

  const ip = clientIp(request.headers);
  const failKey = `mcp-auth:${ip}`;
  if (recent(failKey, FAILURES.windowMs) >= FAILURES.max)
    return refuse(429, "Too many requests with a wrong API key from this address. Wait a few minutes, then check the key.", { "Retry-After": "600" });

  const token = bearerToken(request.headers.get("authorization"));
  const p = token ? await authenticate(token) : null;
  if (!p) {
    hit(failKey, Number.MAX_SAFE_INTEGER, FAILURES.windowMs);
    return refuse(
      401,
      token
        ? "That API key doesn’t work. It may be revoked, mistyped, or its maker left the team. Create a new one in Ductmap under Settings → AI agents."
        : "Send your Ductmap API key as “Authorization: Bearer dm_live_…”. Create one under Settings → AI agents.",
      { "WWW-Authenticate": 'Bearer realm="Ductmap"' },
    );
  }

  const used = await countUse(p.key.id, "requests");
  if (!used.ok) return refuse(429, `This key sent too many requests in the last minute. Wait ${used.retryAfter} seconds.`, { "Retry-After": String(used.retryAfter) });

  return mcp.fetch(request, { authInfo: { token: p.key.prefix, clientId: p.key.id, scopes: [p.key.scope], extra: { principal: p } } });
}
