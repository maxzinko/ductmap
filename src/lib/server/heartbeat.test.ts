import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEARTBEAT_EVERY, pingHeartbeat, resetHeartbeat } from "./heartbeat";

const URL = "https://uptime.example/api/v1/heartbeat/abc";

describe("pingHeartbeat", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    resetHeartbeat();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("OK"));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does nothing without a URL", async () => {
    expect(await pingHeartbeat(1_000_000, undefined)).toBe(false);
    expect(await pingHeartbeat(1_000_000, "")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pings, with a timeout, then not again for five minutes", async () => {
    const t = 10 * HEARTBEAT_EVERY;
    expect(await pingHeartbeat(t, URL)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(URL);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);

    // Every minute of cron runs after that: no ping until five minutes have passed.
    for (let m = 1; m < 5; m++) expect(await pingHeartbeat(t + m * 60_000, URL)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pingHeartbeat(t + HEARTBEAT_EVERY, URL)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("pings once when two runs overlap", async () => {
    const t = 10 * HEARTBEAT_EVERY;
    const [a, b] = await Promise.all([pingHeartbeat(t, URL), pingHeartbeat(t, URL)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never throws when the monitor is down, refuses, or hangs, trying a failed ping once more", async () => {
    const t = 10 * HEARTBEAT_EVERY;
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed")).mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(pingHeartbeat(t, URL)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500 })).mockResolvedValueOnce(new Response("nope", { status: 503 }));
    await expect(pingHeartbeat(t + HEARTBEAT_EVERY, URL)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(console.warn).toHaveBeenCalledTimes(2);

    // A hanging monitor: fetch rejects once the timeout signal fires.
    const timeout = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
    fetchMock.mockRejectedValueOnce(timeout()).mockRejectedValueOnce(timeout());
    await expect(pingHeartbeat(t + 2 * HEARTBEAT_EVERY, URL)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(console.warn).toHaveBeenCalledTimes(3);
  });

  it("gets past a blip on the second try, and doesn't retry a refusal", async () => {
    const t = 10 * HEARTBEAT_EVERY;
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(pingHeartbeat(t, URL)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(console.warn).not.toHaveBeenCalled();

    // A wrong URL won't be right half a second later.
    fetchMock.mockResolvedValueOnce(new Response("no such heartbeat", { status: 404 }));
    await expect(pingHeartbeat(t + HEARTBEAT_EVERY, URL)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});
