// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScreenAwake } from "./useScreenAwake";

/** A phone's wake lock: released by the browser as well as by the page. */
class Sentinel extends EventTarget {
  release = vi.fn(async () => void this.dispatchEvent(new Event("release")));
}

let locks: Sentinel[];
let request: ReturnType<typeof vi.fn>;
let visibility: DocumentVisibilityState;

const show = async (state: DocumentVisibilityState) => {
  visibility = state;
  await act(async () => {
    if (state === "hidden") for (const lock of locks) lock.dispatchEvent(new Event("release"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
};
const start = async (wanted = true) => {
  const hook = renderHook(({ on }) => useScreenAwake(on), { initialProps: { on: wanted } });
  await act(async () => {});
  return hook;
};

beforeEach(() => {
  locks = [];
  visibility = "visible";
  request = vi.fn(async () => {
    const lock = new Sentinel();
    locks.push(lock);
    return lock;
  });
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(() => {
  delete (navigator as { wakeLock?: unknown }).wakeLock;
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe("useScreenAwake", () => {
  it("asks for nothing until it is wanted", async () => {
    const { result } = await start(false);
    expect(request).not.toHaveBeenCalled();
    expect(result.current).toBe(false);
  });

  it("holds the screen while wanted and lets go after", async () => {
    const { result, rerender } = await start();
    expect(result.current).toBe(true);
    await act(async () => rerender({ on: false }));
    expect(locks[0].release).toHaveBeenCalled();
    expect(result.current).toBe(false);
  });

  it("asks again when the driver comes back to the page", async () => {
    const { result } = await start();
    await show("hidden");
    expect(result.current).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await show("visible");
    expect(result.current).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("lets go of a lock that arrives after the driver stopped", async () => {
    let grant: (lock: Sentinel) => void = () => {};
    request.mockReturnValue(new Promise<Sentinel>((resolve) => { grant = resolve; }));
    const { unmount } = await start();
    unmount();
    const late = new Sentinel();
    await act(async () => grant(late));
    expect(late.release).toHaveBeenCalled();
  });

  it("says no when the phone refuses, or has no such thing", async () => {
    request.mockRejectedValue(new Error("battery saver"));
    expect((await start()).result.current).toBe(false);
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    expect((await start()).result.current).toBe(false);
  });
});
