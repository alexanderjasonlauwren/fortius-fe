import { absoluteApiLink, apiClient } from "@/lib/api";

/** Where a tracker sends its positions. */
export function positionUrl(origin?: string): string {
  const base = (apiClient.defaults.baseURL ?? "").replace(/\/+$/, "");
  return absoluteApiLink(`${base}/gps/position`, origin);
}

/**
 * The link Traccar Client reads from a QR code: the address without its query
 * becomes the server, the query fills in the settings.
 *
 * A point every 100 m draws the road without draining the battery; a report
 * every 5 minutes while standing still is how the office knows the phone is
 * on; buffer keeps the points of a stretch without signal and sends them later.
 */
export function phoneSetupLink(token: string, origin?: string): string {
  const settings = new URLSearchParams({
    id: token,
    accuracy: "high",
    distance: "100",
    heartbeat: "300",
    buffer: "true",
    stop_detection: "true",
  });
  return `${positionUrl(origin)}?${settings}`;
}

/** What a Traccar server puts in a device's `forward.url`; it fills in {…}. */
export function forwardUrl(token: string, origin?: string): string {
  return (
    `${positionUrl(origin)}?id=${token}&lat={latitude}&lon={longitude}&timestamp={fixTime}` +
    "&speed={speed}&bearing={course}&accuracy={accuracy}&valid={valid}"
  );
}

/** A phone reports at least every 5 minutes, so 15 of silence means trouble. */
export function isQuiet(lastSeenAt: string | undefined, now = Date.now()): boolean {
  return !lastSeenAt || now - new Date(lastSeenAt).getTime() > 15 * 60_000;
}
