import { connection } from "next/server";
import { handleMcp } from "@/lib/server/mcp/handler";

/**
 * Ductmap's MCP server for AI agents (Streamable HTTP, stateless). Authenticated with an API key from Settings → AI
 * agents; see src/lib/server/mcp/handler.ts and docs/agents.md.
 */
async function handle(request: Request) {
  await connection();
  return handleMcp(request);
}

export { handle as GET, handle as POST, handle as DELETE };
