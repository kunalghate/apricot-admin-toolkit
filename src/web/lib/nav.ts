// Guards against losing work by accident, and a nudge to refresh the uploads list.

import type { Connection } from "../../shared/types";

export type LeaveReason = { kind: "leave" } | { kind: "switch"; to: Connection };
type Guard = (reason: LeaveReason) => Promise<boolean>;

let guard: Guard | null = null;

/** A page with unsaved work sets this; it asks before the user leaves. */
export const setNavigationGuard = (g: Guard | null) => {
  guard = g;
};

export const canLeave = (reason: LeaveReason) => (guard ? guard(reason) : Promise.resolve(true));

/** Tell the sidebar and home page that an upload started, stopped or finished. */
export const notifyUploadsChanged = () => window.dispatchEvent(new Event("aat-uploads-changed"));
