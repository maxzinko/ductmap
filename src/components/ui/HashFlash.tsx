"use client";

import { useEffect } from "react";
import { flashWhenReady } from "./flash";

/** On a page opened at #some-id, flash that element once. */
export function HashFlash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) flashWhenReady(id);
  }, []);
  return null;
}
