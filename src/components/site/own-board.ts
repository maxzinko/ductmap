/**
 * Ductmap's own board, `roadmap.<ROOT_DOMAIN>` (roadmap.ductmap.app in the cloud): the live example the home page's
 * hero shows (lib/server/home-board.ts) and the footer links to. No database here, so the site's static pages can
 * import it. `host` is null when ROOT_DOMAIN isn't set (a build without one); `url` falls back to ours.
 */
export function ownBoard(): { host: string | null; url: string } {
  const root = process.env.ROOT_DOMAIN;
  if (!root) return { host: null, url: "https://roadmap.ductmap.app" };
  const host = `roadmap.${root}`;
  // APP_URL's scheme and port, like subdomainUrl in lib/server/admin.ts: https in production, http://…:3000 on a laptop.
  const app = new URL(process.env.APP_URL && URL.canParse(process.env.APP_URL) ? process.env.APP_URL : "https://localhost");
  return { host, url: `${app.protocol}//${host}${app.port ? `:${app.port}` : ""}` };
}
