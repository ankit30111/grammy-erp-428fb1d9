import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * "?open=<id>" opens that record and "?new=1" opens the empty form, so the search box and other
 * pages can lead straight to them. The word is taken out of the address once it is done: Back and
 * Refresh do not open the window again.
 */
export function useAsked(word: "open" | "new" | "bom", onAsk: (value: string) => void, ready = true) {
  const [params, setParams] = useSearchParams();
  const value = params.get(word);
  const act = useRef(onAsk);
  act.current = onAsk;
  useEffect(() => {
    if (!value || !ready) return;
    act.current(value);
    setParams((now) => { const next = new URLSearchParams(now); next.delete(word); return next; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, ready, word]);
}
