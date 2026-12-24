import { afterEach, describe, expect, it } from "vitest";
import { apiClient } from "@/lib/api";
import { forwardUrl, isQuiet, phoneSetupLink, positionUrl } from "./trackerSetup";

const configured = apiClient.defaults.baseURL;
afterEach(() => { apiClient.defaults.baseURL = configured; });

describe("tracker setup", () => {
  it("gives a full address when the console only knows a path", () => {
    apiClient.defaults.baseURL = "/api/v1";
    expect(positionUrl("https://konsol.test")).toBe("https://konsol.test/api/v1/gps/position");
    apiClient.defaults.baseURL = "http://localhost:8010/api/v1";
    expect(positionUrl("https://konsol.test")).toBe("http://localhost:8010/api/v1/gps/position");
  });

  // Traccar Client takes origin + path as its server and the query as settings.
  it("carries the app's settings in the QR code", () => {
    apiClient.defaults.baseURL = "/api/v1";
    const link = new URL(phoneSetupLink("2-abc", "https://konsol.test"));
    expect(link.origin + link.pathname).toBe("https://konsol.test/api/v1/gps/position");
    expect(Object.fromEntries(link.searchParams)).toEqual({
      id: "2-abc", accuracy: "high", distance: "100", heartbeat: "300", buffer: "true", stop_detection: "true",
    });
  });

  it("leaves the server's placeholders as they are", () => {
    apiClient.defaults.baseURL = "/api/v1";
    expect(forwardUrl("2-abc", "https://konsol.test")).toContain("id=2-abc&lat={latitude}&lon={longitude}&timestamp={fixTime}");
  });

  it("calls a tracker quiet after 15 minutes, or when it never reported", () => {
    const now = Date.parse("2026-12-24T10:00:00Z");
    expect(isQuiet(undefined, now)).toBe(true);
    expect(isQuiet("2026-12-24T09:50:00Z", now)).toBe(false);
    expect(isQuiet("2026-12-24T09:40:00Z", now)).toBe(true);
  });
});
