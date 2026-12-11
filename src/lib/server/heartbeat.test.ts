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

  it("never throws when the monitor is down, refuses, or hangs", async () => {
    const t = 10 * HEARTBEAT_EVERY;
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(pingHeartbeat(t, URL)).resolves.toBe(true);

    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500 }));
    await expect(pingHeartbeat(t + HEARTBEAT_EVERY, URL)).resolves.toBe(true);

    // A hanging monitor: fetch rejects once the timeout signal fires.
    fetchMock.mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    await expect(pingHeartbeat(t + 2 * HEARTBEAT_EVERY, URL)).resolves.toBe(true);
    expect(console.warn).toHaveBeenCalledTimes(3);
  });
});
