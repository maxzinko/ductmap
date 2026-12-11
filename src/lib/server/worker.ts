import "server-only";
import { runJobs } from "./jobs";

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

/** Self-hosted: run the background jobs (sending email, digests) every 15 seconds inside the app process. */
export function startWorker(every = 15_000) {
  if (timer) return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runJobs();
    } catch (error) {
      console.error("[ductmap] Background jobs failed:", error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, every);
  timer.unref?.();
  void tick();
}
