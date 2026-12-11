import { connection } from "next/server";
import { readUpload } from "@/lib/server/uploads";

/** Serves uploaded logos. SVGs get a locked-down CSP so a script inside one can't run on this origin. */
export async function GET(_req: Request, ctx: RouteContext<"/uploads/[name]">) {
  await connection();
  const file = await readUpload((await ctx.params).name);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.type,
      // Names are random and never reused, so browsers and the CDN in front (s-maxage) can keep them for good.
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
