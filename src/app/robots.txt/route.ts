import { connection } from "next/server";
import { crawlTarget, PRIVATE_PATHS, suspendedHere } from "@/lib/server/crawl";

/**
 * robots.txt per host: public pages open to search engines, team and personal pages closed, the sitemap named. A
 * suspended board's host is open too, with no sitemap, so crawlers find its pages gone.
 */
export async function GET() {
  await connection();
  const target = await crawlTarget();
  const open = !!target || (await suspendedHere());
  const lines = ["User-agent: *", ...(open ? ["Allow: /"] : ["Disallow: /"]), ...PRIVATE_PATHS.map((p) => `Disallow: ${p}`)];
  if (target) lines.push("", `Sitemap: ${target.origin}/sitemap.xml`);
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
