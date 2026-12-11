/** What a new board starts with. Shared by the setup wizard and the demo seed. */
export const DEFAULT_STATUSES = [
  { kind: "backlog", label: "Backlog", color: "gray", description: "Good ideas, not scheduled yet." },
  { kind: "planned", label: "Planned", color: "violet", description: "On the list. Starting soon." },
  { kind: "progress", label: "In progress", color: "amber", description: "Being built right now." },
  { kind: "done", label: "Shipped", color: "green", description: "Shipped. Go try it!" },
] as const;

/** Other names to offer for each status (the stages step of sign-up, Settings → Roadmap). Its meaning never changes. */
export const STATUS_SUGGESTIONS = {
  backlog: ["Considering", "Ideas", "Someday", "Daydreams"],
  planned: ["Up next", "Next", "Coming soon", "Soon™"],
  progress: ["Working on it", "Now", "Building", "Cooking"],
  done: ["Done", "Live", "Released", "Out now"],
} as const satisfies Record<(typeof DEFAULT_STATUSES)[number]["kind"], readonly string[]>;

/** "Harbor Invoicing!" → "harbor-invoicing". Empty names fall back to "board". */
export function slugify(name: string) {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return s || "board";
}
