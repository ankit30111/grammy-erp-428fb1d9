import { useEffect, useRef, useState } from "react";

/** Ticks in a list. ids = what can be ticked now, in the order of the screen. Shift and a click ticks everything in between. key: another list starts without ticks. */
export function useTicks(ids: string[], key = "") {
  const [set, setSet] = useState<Set<string>>(new Set()), last = useRef(""), shift = useRef(false);
  useEffect(() => { setSet(new Set()); last.current = ""; }, [key]);
  useEffect(() => { const f = (e: MouseEvent | KeyboardEvent) => { shift.current = e.shiftKey; }; for (const n of ["click", "keydown"] as const) window.addEventListener(n, f, true); return () => { for (const n of ["click", "keydown"] as const) window.removeEventListener(n, f, true); }; }, []);
  const picked = ids.filter((id) => set.has(id));
  const tick = (id: string, on: boolean) => {
    const a = ids.indexOf(last.current), b = ids.indexOf(id), many = shift.current && a >= 0 && b >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id];
    last.current = id; setSet((old) => { const n = new Set(old); many.forEach((x) => (on ? n.add(x) : n.delete(x))); return n; });
  };
  const all: boolean | "indeterminate" = ids.length > 0 && picked.length === ids.length ? true : picked.length ? "indeterminate" : false;
  return { picked, has: (id: string) => set.has(id), tick, all, tickAll: (on: boolean) => setSet(new Set(on ? ids : [])), clear: () => setSet(new Set()) };
}
