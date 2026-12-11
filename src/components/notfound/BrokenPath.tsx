"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const noop = () => () => {};
function address() {
  const { host, pathname } = window.location;
  try {
    return host + decodeURI(pathname);
  } catch {
    return host + pathname;
  }
}

/**
 * The address that missed, as a chip. A 404 page is shared by every URL that misses, so it is read in the browser;
 * the server renders an invisible placeholder of the same height.
 */
export function BrokenPath({ className, emptyClassName, children }: { className: string; emptyClassName: string; children: ReactNode }) {
  const path = useSyncExternalStore(noop, address, () => "");
  return (
    <span className={`${className} ${path ? "" : emptyClassName}`} aria-hidden={path ? undefined : true}>
      {children}
      <span>{path || " "}</span>
    </span>
  );
}
