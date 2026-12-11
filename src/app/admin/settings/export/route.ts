import { connection } from "next/server";
import { adminScope, atLeast } from "@/lib/server/admin";
import { exportBoard } from "@/lib/server/admin-settings";
import { staleBoard } from "@/lib/board-switch";

/**
 * Settings → Data → Export: everything on the board as one JSON file, for owners and admins. Voters' emails are in
 * it (it's the board's data), so editors can't download it. `?board=` is the board the page was showing: a tab left
 * on another board doesn't download this one.
 */
export async function GET(request: Request) {
  await connection();
  const scope = await adminScope();
  if (!scope) return Response.json({ error: "Sign in first." }, { status: 401 });
  const asked = new URL(request.url).searchParams.get("board");
  const stale = staleBoard(
    asked,
    scope.board.id,
    scope.boards.map((b) => b.board.id),
  );
  if (stale) return Response.json({ error: stale }, { status: 409 });
  if (!atLeast(scope.role, "admin")) return Response.json({ error: "Ask an admin to export the board." }, { status: 403 });
  const data = await exportBoard(scope.board);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="ductmap-${scope.board.slug}-${day}.json"`,
      "cache-control": "no-store",
    },
  });
}
