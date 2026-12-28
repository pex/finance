import { createSignal } from "solid-js";

/** A finger has to move this far sideways before it picks a year. Otherwise scrolling past the curve would change it. */
const DRAG = 6;

type Pointer = PointerEvent & { currentTarget: HTMLElement };

/** Picks a year by click or drag on an element that is as wide as the years. `preview` is the year under the mouse. */
export function createYearPicker(years: () => [first: number, last: number], onPick: (year: number) => void) {
  const [preview, setPreview] = createSignal<number | null>(null);
  let start: { x: number; y: number } | null = null;

  const yearAt = (e: MouseEvent & { currentTarget: HTMLElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    const [first, last] = years();
    return Math.min(last, Math.max(first, Math.round(first + ((e.clientX - box.left) / box.width) * (last - first))));
  };
  const pick = (e: MouseEvent & { currentTarget: HTMLElement }) => {
    setPreview(null);
    onPick(yearAt(e));
  };
  const down = (e: Pointer) => {
    if (e.button !== 0) return;
    if (e.pointerType === "touch") start = { x: e.clientX, y: e.clientY };
    else {
      e.currentTarget.setPointerCapture(e.pointerId);
      pick(e);
    }
  };
  const move = (e: Pointer) => {
    if (e.pointerType !== "touch") {
      if (e.buttons & 1) pick(e);
      else setPreview(yearAt(e));
      return;
    }
    if (start) {
      const [dx, dy] = [Math.abs(e.clientX - start.x), Math.abs(e.clientY - start.y)];
      if (dx < DRAG || dx < dy) return;
      start = null;
    }
    pick(e);
  };
  return { preview, down, move, pick, cancel: () => { start = null; }, leave: () => setPreview(null) };
}
