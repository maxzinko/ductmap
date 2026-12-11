import { connection } from "next/server";
import { crawlTarget } from "@/lib/server/crawl";

/** sitemap.xml per host: the marketing pages on the cloud's app host, a board's public sections on its own host. */
export async function GET() {
  await connection();
  const target = await crawlTarget();
  if (!target) return new Response("Not found", { status: 404 });
  const urls = target.paths.map((p) => `  <url><loc>${target.origin}${p === "/" ? "/" : p}</loc></url>`).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
