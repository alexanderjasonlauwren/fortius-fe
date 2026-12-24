import { useEffect, useState } from "react";

/**
 * Keeps the phone's screen on while `wanted`, and answers whether it is.
 *
 * A web page stops reading GPS the moment the screen locks, so a sopir sharing
 * their route needs the screen lit. The browser drops the lock whenever the
 * page is hidden (another app, a call) and never gives it back by itself, so
 * it is asked for again each time the page returns. It cannot stop the power
 * button, and a phone may refuse it, in battery saver for one.
 */
export function useScreenAwake(wanted: boolean): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!wanted || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let ended = false;

    const ask = async () => {
      if (asking || lock || document.visibilityState !== "visible") return;
      asking = true;
      try {
        const granted = await navigator.wakeLock.request("screen");
        if (ended) {
          void granted.release();
          return;
        }
        lock = granted;
        granted.addEventListener("release", () => {
          lock = null;
          if (!ended) setHeld(false);
        });
        setHeld(true);
      } catch {
        // Refused by the phone. The page says so; there is nothing to retry
        // until the driver comes back to it.
      } finally {
        asking = false;
      }
    };
    const onVisibility = () => void ask();

    void ask();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      ended = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void lock?.release();
      setHeld(false);
    };
  }, [wanted]);

  return held;
}
