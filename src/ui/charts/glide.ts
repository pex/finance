import { createEffect, createSignal, onCleanup, untrack } from "solid-js";
import type { Band, Point } from "./scales.ts";

/** Everything in a chart that moves when a value or the scale changes. */
export interface Frame {
  /** Value at the top of the scale. */
  top: number;
  second: Point[];
  bands: Band[];
}

/** A picture between two frames. New bands grow out of the curve, and bands that are gone shrink back into it. */
export function between(from: Frame, to: Frame, share: number): Frame {
  if (share >= 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * share;
  const second = to.second.map((p, i) => ({ year: p.year, value: mix(from.second[i]?.value ?? p.value, p.value) }));
  const at = (points: Point[], i: number) => (points[i] ?? points.at(-1)!).value;
  const bands = Array.from({ length: Math.max(from.bands.length, to.bands.length) }, (_, k): Band => {
    const [a, b] = [from.bands[k], to.bands[k]];
    return {
      ...(b ?? a)!,
      points: (b ?? a)!.points.map(({ year }, i) => {
        const start = a ? (a.points[i] ?? b?.points[i]) : null;
        const end = b?.points[i];
        return {
          year,
          low: mix(start?.low ?? at(from.second, i), end?.low ?? at(to.second, i)),
          high: mix(start?.high ?? at(from.second, i), end?.high ?? at(to.second, i)),
        };
      }),
    };
  });
  return { top: mix(from.top, to.top), second, bands };
}

const DURATION = 350;

/** Follows the target in small steps, so that curve, bands and scale move together. */
export function createGlide(target: () => Frame): () => Frame {
  const [shown, setShown] = createSignal(untrack(target));
  let request = 0;
  onCleanup(() => cancelAnimationFrame(request));
  createEffect(target, (to) => {
    cancelAnimationFrame(request);
    const from = untrack(shown);
    if (from === to) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(to);
      return;
    }
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const share = Math.min(1, (now - start) / DURATION);
      setShown(between(from, to, 1 - (1 - share) ** 3));
      if (share < 1) request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
  });
  return shown;
}
