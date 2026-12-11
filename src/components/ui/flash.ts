/**
 * Land on an element after a jump (a release from an item, a request from the roadmap) and flash it once.
 * The target may not exist yet when navigating to another page, so this waits for it briefly.
 */
export function flashWhenReady(id: string, { scroll = false, timeout = 3000 } = {}) {
  const start = performance.now();
  const tick = () => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
      const r = el.getBoundingClientRect();
      if (scroll || r.top < 96 || r.bottom > window.innerHeight - 60) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      }
      return;
    }
    if (performance.now() - start < timeout) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
