/** The phones and GPS units that report a truck's position on their own. */
import { getOne, send } from "@/lib/api";

export type TrackerKind = "phone" | "gps";

export interface Tracker {
  id: string;
  vehicle_id: string;
  plate_number: string;
  kind: TrackerKind;
  name: string;
  last_seen_at?: string;
  battery_pct?: number;
}

/** The token is in the answer to adding a tracker and nowhere after that. */
export interface NewTracker extends Tracker {
  token: string;
}

export const getTrackers = () => getOne<Tracker[]>("/gps/trackers");

export const addTracker = (input: { vehicle_id: string; kind: TrackerKind; name: string }) =>
  send<NewTracker>("post", "/gps/trackers", input);

export const removeTracker = (id: string) => send<void>("delete", `/gps/trackers/${id}`);
