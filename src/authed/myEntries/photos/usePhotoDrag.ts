import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export interface ActivePhotoDrag {
  fromIndex: number;
  overIndex: number | null;
  x: number;
  y: number;
}

const MOUSE_DRAG_THRESHOLD_PX = 6;
const GRIP_DRAG_THRESHOLD_PX = 4;
const TOUCH_SCROLL_CANCEL_PX = 8;
const TOUCH_LONG_PRESS_MS = 200;

/**
 * Pointer-based drag-and-drop for the cover hero + thumbnail strip.
 * - Mouse drags start after 6px of movement from anywhere on a photo.
 * - Touch drags start immediately from a grip handle, or after a 200ms
 *   long-press on a photo body (cancelling cleanly if the user scrolls).
 */
export function usePhotoDrag({
  enabled,
  onMove,
}: {
  enabled: boolean;
  onMove: (fromIndex: number, toIndex: number) => void;
}) {
  const [activeDrag, setActiveDrag] = useState<ActivePhotoDrag | null>(null);
  const slotElementsRef = useRef<Map<number, HTMLElement>>(new Map());
  const onMoveRef = useRef(onMove);
  const lastDragEndedAtRef = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const registerSlot = useCallback((index: number, el: HTMLElement | null) => {
    if (el) slotElementsRef.current.set(index, el);
    else slotElementsRef.current.delete(index);
  }, []);

  const findSlotAtPoint = useCallback((x: number, y: number): number | null => {
    for (const [index, el] of slotElementsRef.current.entries()) {
      const rect = el.getBoundingClientRect();
      if (
        x >= rect.left &&
        x <= rect.right &&
        y >= rect.top &&
        y <= rect.bottom
      )
        return index;
    }
    return null;
  }, []);

  const shouldIgnoreClick = useCallback(
    () => Date.now() - lastDragEndedAtRef.current < 250,
    [],
  );

  const startPointerTracking = useCallback(
    (
      index: number,
      event: ReactPointerEvent<HTMLElement>,
      options: { immediate: boolean },
    ) => {
      if (!enabled) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;

      // Cancel any stray prior gesture before starting a fresh one
      cleanupRef.current?.();

      const pointerId = event.pointerId;
      const startX = event.clientX;
      const startY = event.clientY;
      const isMouse = event.pointerType === "mouse";
      const immediate = isMouse || options.immediate;

      let dragging = false;
      let currentX = startX;
      let currentY = startY;
      let overIndex: number | null = index;
      let longPressTimer: number | null = null;

      const clearTimer = () => {
        if (longPressTimer !== null) {
          window.clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };

      const activateDrag = (x: number, y: number) => {
        dragging = true;
        overIndex = findSlotAtPoint(x, y) ?? index;
        setActiveDrag({ fromIndex: index, overIndex, x, y });
        if (
          !isMouse &&
          typeof navigator !== "undefined" &&
          "vibrate" in navigator
        )
          navigator.vibrate(10);
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        currentX = moveEvent.clientX;
        currentY = moveEvent.clientY;
        const dist = Math.hypot(currentX - startX, currentY - startY);

        if (!dragging) {
          if (immediate) {
            const threshold = options.immediate
              ? GRIP_DRAG_THRESHOLD_PX
              : MOUSE_DRAG_THRESHOLD_PX;
            if (dist >= threshold) activateDrag(currentX, currentY);
            return;
          }
          // Touch on photo body: moving before the long-press fires means the
          // user is scrolling the page, so get out of the way.
          if (dist >= TOUCH_SCROLL_CANCEL_PX) stop();
          return;
        }

        overIndex = findSlotAtPoint(currentX, currentY);
        setActiveDrag({
          fromIndex: index,
          overIndex,
          x: currentX,
          y: currentY,
        });
      };

      const handleTouchMove = (touchEvent: TouchEvent) => {
        if (dragging) touchEvent.preventDefault();
      };

      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") stop();
      };

      const handlePointerUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        const finalTarget = dragging
          ? (findSlotAtPoint(upEvent.clientX, upEvent.clientY) ?? overIndex)
          : null;
        const wasDragging = dragging;
        stop();

        if (wasDragging) {
          lastDragEndedAtRef.current = Date.now();
          if (finalTarget !== null && finalTarget !== index)
            onMoveRef.current(index, finalTarget);
        }
      };

      const handlePointerCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        if (dragging) lastDragEndedAtRef.current = Date.now();
        stop();
      };

      const stop = () => {
        clearTimer();
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handlePointerCancel);
        window.removeEventListener("touchmove", handleTouchMove);
        window.removeEventListener("keydown", handleKeyDown);
        cleanupRef.current = null;
        if (dragging) setActiveDrag(null);
      };

      cleanupRef.current = stop;
      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handlePointerCancel);
      window.addEventListener("touchmove", handleTouchMove, { passive: false });
      window.addEventListener("keydown", handleKeyDown);

      if (!immediate)
        longPressTimer = window.setTimeout(() => {
          longPressTimer = null;
          activateDrag(currentX, currentY);
        }, TOUCH_LONG_PRESS_MS);
    },
    [enabled, findSlotAtPoint],
  );

  return {
    activeDrag,
    registerSlot,
    startPointerTracking,
    shouldIgnoreClick,
  };
}
