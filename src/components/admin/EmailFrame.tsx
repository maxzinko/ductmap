"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A real email's HTML (src/lib/emails), shown in a sandboxed frame: exactly what's sent, isolated from the admin's
 * styles. It grows to the email's height, follows the admin's light or dark theme (in dark, the email's own
 * `prefers-color-scheme: dark` rules apply, as in a mail app that honours them), and its links don't navigate.
 */
export function EmailFrame({ html, title, className }: { html: string; title: string; className?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(480);
  const [scheme, setScheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const root = document.documentElement;
    const read = () => setScheme(root.getAttribute("data-theme") === "dark" ? "dark" : "light");
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: ResizeObserver | null = null;
    const fit = () => {
      const doc = frame.contentDocument;
      if (!doc?.body) return;
      // Links show where they go, but stay in the admin.
      doc.addEventListener("click", (e) => {
        if ((e.target as Element | null)?.closest?.("a")) e.preventDefault();
      });
      const size = () => setHeight(Math.ceil(doc.documentElement.scrollHeight));
      size();
      observer?.disconnect();
      observer = new ResizeObserver(size);
      observer.observe(doc.body);
    };
    frame.addEventListener("load", fit);
    fit();
    return () => {
      frame.removeEventListener("load", fit);
      observer?.disconnect();
    };
  }, [html, scheme]);

  const doc = scheme === "dark" ? html.replace("@media (prefers-color-scheme:dark){", "@media all{") : html;

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={doc}
      sandbox="allow-same-origin"
      className={className}
      style={{ display: "block", width: "100%", height, border: 0, colorScheme: scheme }}
    />
  );
}
