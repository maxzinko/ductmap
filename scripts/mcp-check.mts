// Checks a Ductmap MCP server end to end with the official MCP client: connects (once as a 2025 client, like most
// assistants today, and once negotiating the 2026-07-28 protocol), lists the tools and calls get_board. With
// --write and a read-and-write key it also creates a team-only item and archives it again.
//
//   DUCTMAP_MCP_URL=https://ductmap.com/api/mcp DUCTMAP_KEY=dm_live_… npx tsx scripts/mcp-check.mts [--write]
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const url = process.env.DUCTMAP_MCP_URL ?? "http://localhost:3000/api/mcp";
const key = process.env.DUCTMAP_KEY;
const write = process.argv.includes("--write");
if (!key) {
  console.error("Set DUCTMAP_KEY to an API key from Settings → AI agents.");
  process.exit(2);
}

type Result = { content?: { type: string; text?: string }[]; isError?: boolean };
const text = (r: Result) => r.content?.find((c) => c.type === "text")?.text ?? "";

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const r = (await client.callTool({ name, arguments: args })) as Result;
  if (r.isError) throw new Error(`${name}: ${text(r)}`);
  return JSON.parse(text(r));
}

for (const era of ["legacy", "auto"] as const) {
  const client = new Client({ name: "ductmap-mcp-check", version: "1.0.0" }, era === "auto" ? { versionNegotiation: { mode: "auto" } } : {});
  const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${key}` } } });
  await client.connect(transport);
  const { tools } = await client.listTools();
  const board = await call(client, "get_board", {});
  console.log(`${era === "legacy" ? "2025 client" : "auto-negotiated client"}: ${tools.length} tools, board “${board.board.name}”, ${board.statuses.length} statuses, key “${board.key.name}” (${board.key.scope})`);
  if (write && era === "legacy") {
    const made = await call(client, "create_item", { title: `MCP check ${new Date().toISOString().slice(0, 16)}`, visibility: "team" });
    const gone = await call(client, "archive_item", { id: made.item.id });
    console.log(`  wrote: created “${made.item.title}” in ${made.item.status}, archived: ${gone.archived}`);
  }
  await client.close();
}
console.log("OK");
