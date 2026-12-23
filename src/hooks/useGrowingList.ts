import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A long list draws its first rows at once and the rest while the person scrolls down, so typing in
 * the search box stays quick with thousands of records. `key` is anything that starts the list over
 * (the search text, a filter). Put `more` on an empty element under the last row.
 */
export function useGrowingList(total: number, key: string, step = 120) {
  const [shown, setShown] = useState(step);
  const watcher = useRef<IntersectionObserver>();
  useEffect(() => { setShown(step); }, [key, step]);
  const more = useCallback((el: HTMLElement | null) => {
    watcher.current?.disconnect();
    if (!el) return;
    watcher.current = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setShown((n) => n + step); }, { rootMargin: "600px" });
    watcher.current.observe(el);
  }, [step]);
  /** Makes sure that the record at this place is drawn, for example after going to it with the arrows. */
  const reach = useCallback((index: number) => setShown((n) => Math.max(n, index + 20)), []);
  return { shown: Math.min(shown, total), hasMore: shown < total, more, reach };
}
