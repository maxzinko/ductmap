/**
 * The changelog as an RSS 2.0 feed (`/changelog.rss`), for feed readers and for tools that post releases to Slack
 * or Discord. One <item> per published post, newest first, with the post's story and release notes as HTML.
 *
 * Pure: the route (app/s/[host]/changelog.rss) loads the board and posts and passes them in.
 */
import { parseInline, parsePostBody, type Inline, type NoteTag } from "./post-body";

export type FeedPost = {
  id: string;
  title: string;
  version: string | null;
  body: string;
  tags: string[];
  publishedAt: Date;
  items: { id: string; title: string }[];
};

export type FeedBoard = {
  name: string;
  tagline: string | null;
  origin: string;
  /** Items a visitor can open on the public roadmap. Others a post closes are named without a link. */
  onRoadmap: ReadonlySet<string>;
};

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Characters XML 1.0 doesn't allow at all (control characters a pasted post might carry). */
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");

const LABEL: Record<NoteTag, string> = { new: "New", improved: "Improved", fixed: "Fixed" };
const isTag = (t: string): t is NoteTag => Object.hasOwn(LABEL, t);

/** Feed readers show the post away from the site, so links to "/requests" need the board's address. */
function absolute(href: string, origin: string) {
  if (href.startsWith("/")) return origin + href;
  if (href.startsWith("#")) return `${origin}/changelog${href}`;
  return href;
}

function inline(nodes: Inline[], origin: string): string {
  return nodes
    .map((n) => {
      if (n.t === "text") return html(n.v);
      if (n.t === "a") return `<a href="${html(absolute(n.href, origin))}">${inline(n.c, origin)}</a>`;
      const tag = n.t === "b" ? "strong" : "em";
      return `<${tag}>${inline(n.c, origin)}</${tag}>`;
    })
    .join("");
}

/** A post's body as the HTML a feed reader shows: the story, the release notes, and what it closes on the roadmap. */
export function postHtml(post: Pick<FeedPost, "body" | "items">, origin: string, onRoadmap: ReadonlySet<string> = new Set()): string {
  const { prose, notes } = parsePostBody(post.body);
  const md = (s: string) => inline(parseInline(s), origin);
  let out = "";
  for (const b of prose) out += b.kind === "p" ? `<p>${md(b.text)}</p>` : `<ul>${b.items.map((i) => `<li>${md(i)}</li>`).join("")}</ul>`;
  if (notes.length) out += `<ul>${notes.map((n) => `<li>${n.tag ? `<strong>${LABEL[n.tag]}:</strong> ` : ""}${md(n.text)}</li>`).join("")}</ul>`;
  if (post.items.length) {
    const links = post.items.map((i) =>
      onRoadmap.has(i.id) ? `<a href="${html(`${origin}/?item=${encodeURIComponent(i.id)}`)}">${html(i.title)}</a>` : html(i.title),
    );
    out += `<p>Closes ${links.join(", ")} on the roadmap.</p>`;
  }
  return out;
}

export const postLink = (origin: string, id: string) => `${origin}/changelog#entry-${id}`;

/** How many posts the feed carries. Readers keep what they've already fetched, so older ones aren't lost to them. */
export const FEED_SIZE = 50;

export function changelogRss(board: FeedBoard, posts: FeedPost[]): string {
  const self = `${board.origin}/changelog.rss`;
  const recent = posts.slice(0, FEED_SIZE);
  const items = recent.map((p) => {
    const title = p.version ? `${p.title} (v${p.version.replace(/^v/i, "")})` : p.title;
    const link = postLink(board.origin, p.id);
    return [
      "    <item>",
      `      <title>${xml(clean(title))}</title>`,
      `      <link>${xml(link)}</link>`,
      `      <guid isPermaLink="false">${xml(`ductmap:post:${p.id}`)}</guid>`,
      `      <pubDate>${p.publishedAt.toUTCString()}</pubDate>`,
      ...p.tags.filter(isTag).map((t) => `      <category>${LABEL[t]}</category>`),
      // CDATA can't hold "]]>"; split it across two sections.
      `      <description><![CDATA[${clean(postHtml(p, board.origin, board.onRoadmap)).replace(/]]>/g, "]]]]><![CDATA[>")}]]></description>`,
      "    </item>",
    ].join("\n");
  });
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`,
    "  <channel>",
    `    <title>${xml(clean(`${board.name} changelog`))}</title>`,
    `    <link>${xml(`${board.origin}/changelog`)}</link>`,
    `    <description>${xml(clean(board.tagline || `What’s new in ${board.name}.`))}</description>`,
    `    <atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>`,
    "    <generator>Ductmap</generator>",
    ...(recent[0] ? [`    <lastBuildDate>${recent[0].publishedAt.toUTCString()}</lastBuildDate>`] : []),
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
