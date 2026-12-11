import { BoardNotFound } from "@/components/notfound/BoardNotFound";

/**
 * A board page that turns out not to exist while it renders (a section the owner switched off). The page has
 * already started streaming by then, so the status stays 200 (Next adds noindex). Unknown paths never get here:
 * the proxy sends them to app/s404, which answers with a real 404.
 */
export default function NotFound() {
  return <BoardNotFound />;
}
