import { useRef } from "react";
import { toast } from "sonner";

const WAIT_MS = 6000;

/**
 * A click next to the window, or Esc, must not throw away what was typed. With unsaved changes the
 * first try to close warns, a second one within a few seconds closes.
 */
export function useSafeClose(unsaved: boolean, close: () => void) {
  const warnedAt = useRef(0);
  return () => {
    if (!unsaved || Date.now() - warnedAt.current < WAIT_MS) { warnedAt.current = 0; close(); return; }
    warnedAt.current = Date.now();
    toast.warning("Not saved yet", { description: "Save first, or close once more to drop the changes.", duration: WAIT_MS });
  };
}
