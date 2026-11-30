// Asks before the user leaves a tool's steps, or switches connections, while there is work in them.
import { useEffect } from "react";
import { useConfirm } from "../components/Dialog";
import { setNavigationGuard } from "./nav";

/** `lost` says what goes, like "The field choices made here". */
export function useLeaveGuard(active: boolean, lost: string, stepsName: string) {
  const confirm = useConfirm();
  useEffect(() => {
    if (!active) return;
    setNavigationGuard((reason) => {
      if (reason.kind === "switch") {
        const env = reason.to.environment === "production" ? "Production" : "Sandbox";
        const where = reason.to.name.toLowerCase() === env.toLowerCase() ? env : `${reason.to.name} (${env})`;
        return confirm({
          title: `Switch to ${reason.to.name}?`,
          body: `The ${stepsName} start again for ${where}. ${lost} will be lost.`,
          confirmLabel: "Switch",
          cancelLabel: "Stay",
          tone: "danger",
        });
      }
      return confirm({ title: "Leave this page?", body: `${lost} will be lost.`, confirmLabel: "Leave", cancelLabel: "Stay", tone: "danger" });
    });
    return () => setNavigationGuard(null);
  }, [active]);
}

/** Once a job has started, nothing is lost by moving on. */
export const releaseLeaveGuard = () => setNavigationGuard(null);
