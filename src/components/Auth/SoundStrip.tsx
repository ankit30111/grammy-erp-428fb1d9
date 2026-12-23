import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";

const BARS = 56;
/** The shape at rest: a low, uneven line, as when nothing plays. */
const REST = Array.from({ length: BARS }, (_, i) => 0.08 + 0.1 * Math.abs(Math.sin(i * 0.55)) + 0.07 * Math.abs(Math.sin(i * 0.21 + 1)));

export interface Sound { play: (loudness?: number) => void }

/**
 * A level meter along the foot of the sign-in page. It lies still, and answers every key that is
 * pressed, the way a speaker answers a sound.
 */
export const SoundStrip = forwardRef<Sound>(function SoundStrip(_, ref) {
  const row = useRef<HTMLDivElement>(null);

  const play = useCallback((loudness = 0.4) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const at = BARS * (0.25 + Math.random() * 0.5);
    row.current?.querySelectorAll<HTMLElement>("i").forEach((bar, i) => {
      const far = Math.abs(i - at) / BARS;
      const top = Math.min(1, REST[i] + loudness * Math.exp(-far * far * 26) * (0.55 + Math.random() * 0.75));
      bar.animate([{ transform: `scaleY(${REST[i]})` }, { transform: `scaleY(${top})`, offset: 0.22 }, { transform: `scaleY(${REST[i]})` }],
        { duration: 620, delay: far * 260, easing: "cubic-bezier(.16,1,.3,1)" });
    });
  }, []);

  useImperativeHandle(ref, () => ({ play }), [play]);
  useEffect(() => { const t = window.setTimeout(() => play(0.8), 250); return () => window.clearTimeout(t); }, [play]);

  return (
    <div ref={row} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[30vh] items-end gap-[3px] px-3 sm:gap-1.5 sm:px-6">
      {REST.map((h, i) => <i key={i} className="h-full flex-1 origin-bottom rounded-t-[5px] bg-primary/[0.13] max-sm:odd:hidden" style={{ transform: `scaleY(${h})` }} />)}
    </div>
  );
});
