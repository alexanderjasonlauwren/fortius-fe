import { useEffect, useState } from "react";

/**
 * The value once it has stopped changing for `delayMs`, so a search box
 * asks the server once per pause instead of once per keystroke.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
