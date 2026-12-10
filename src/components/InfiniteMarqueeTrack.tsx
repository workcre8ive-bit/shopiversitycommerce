import React from "react";
import { cn } from "../lib/utils";

interface InfiniteMarqueeTrackProps<T> {
  items: readonly T[];
  renderItem: (item: T, copyKey: string, itemIndex: number) => React.ReactNode;
  speedPxPerSec?: number;
  gapClassName?: string;
  className?: string;
  trackClassName?: string;
  edgeFade?: boolean;
  ariaLabel?: string;
}

export default function InfiniteMarqueeTrack<T>({
  items,
  renderItem,
  speedPxPerSec = 30,
  gapClassName = "gap-3",
  className,
  trackClassName = "items-center",
  edgeFade = true,
  ariaLabel,
}: InfiniteMarqueeTrackProps<T>) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const firstHalfRef = React.useRef<HTMLDivElement | null>(null);
  const secondHalfRef = React.useRef<HTMLDivElement | null>(null);

  const [halfCopies, setHalfCopies] = React.useState<number>(() => {
    if (items.length === 0) return 1;
    if (items.length <= 2) return 4;
    if (items.length <= 4) return 2;
    return 1;
  });

  const posRef = React.useRef<number>(0);
  const lastWrittenScrollRef = React.useRef<number>(0);
  const loopDistanceRef = React.useRef<number>(0);

  const hoverPausedRef = React.useRef<boolean>(false);
  const scrollPausedRef = React.useRef<boolean>(false);
  const focusPausedRef = React.useRef<boolean>(false);
  const lastTouchTimeRef = React.useRef<number>(0);
  const resumeTimerRef = React.useRef<number | null>(null);
  const scrollEventTimerRef = React.useRef<number | null>(null);

  const clearResumeTimer = React.useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const clearScrollEventTimer = React.useCallback(() => {
    if (scrollEventTimerRef.current !== null) {
      window.clearTimeout(scrollEventTimerRef.current);
      scrollEventTimerRef.current = null;
    }
  }, []);

  const scheduleResumeAfterScroll = React.useCallback(
    (delayMs = 850) => {
      scrollPausedRef.current = true;
      // If user intentionally scrolled (wheel, trackpad, touch, or scrollbar),
      // do not let a resting pointer keep the marquee frozen once scrolling settles.
      hoverPausedRef.current = false;
      clearResumeTimer();
      resumeTimerRef.current = window.setTimeout(() => {
        const container = containerRef.current;
        const loopDistance = loopDistanceRef.current;
        if (container && loopDistance > 0) {
          let current = container.scrollLeft;
          if (current >= loopDistance) {
            current = current % loopDistance;
            container.scrollLeft = current;
          }
          posRef.current = current;
          lastWrittenScrollRef.current = current;
        }
        scrollPausedRef.current = false;
        hoverPausedRef.current = false;
        focusPausedRef.current = false;
        resumeTimerRef.current = null;
      }, delayMs);
    },
    [clearResumeTimer]
  );

  React.useEffect(() => {
    return () => {
      clearResumeTimer();
      clearScrollEventTimer();
    };
  }, [clearResumeTimer, clearScrollEventTimer]);

  const measureAndAdjustCopies = React.useCallback(() => {
    const container = containerRef.current;
    const firstHalf = firstHalfRef.current;
    const secondHalf = secondHalfRef.current;
    if (!container || !firstHalf || !secondHalf || items.length === 0) {
      loopDistanceRef.current = 0;
      return;
    }

    const containerW = container.clientWidth;
    const firstW = firstHalf.scrollWidth;
    const distance = secondHalf.offsetLeft - firstHalf.offsetLeft;
    if (distance > 0) {
      loopDistanceRef.current = distance;
      if (posRef.current >= distance) {
        posRef.current = posRef.current % distance;
      }
    }

    if (containerW > 0 && firstW > 0) {
      const singleCopyW = firstW / Math.max(1, halfCopies);
      const neededCopies = Math.max(
        1,
        Math.min(12, Math.ceil((containerW + 64) / Math.max(1, singleCopyW)))
      );
      if (neededCopies !== halfCopies) {
        setHalfCopies(neededCopies);
      }
    }
  }, [halfCopies, items.length]);

  React.useLayoutEffect(() => {
    measureAndAdjustCopies();
  }, [measureAndAdjustCopies]);

  React.useEffect(() => {
    const container = containerRef.current;
    const firstHalf = firstHalfRef.current;
    if (!container || !firstHalf || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => {
      measureAndAdjustCopies();
    });
    observer.observe(container);
    observer.observe(firstHalf);

    return () => observer.disconnect();
  }, [measureAndAdjustCopies]);

  React.useEffect(() => {
    if (items.length === 0) return;

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const container = containerRef.current;
      const loopDistance = loopDistanceRef.current;
      const isPaused =
        hoverPausedRef.current ||
        scrollPausedRef.current ||
        focusPausedRef.current;

      if (container && loopDistance > 0 && !isPaused) {
        const currentScroll = container.scrollLeft;
        if (Math.abs(currentScroll - lastWrittenScrollRef.current) > 2) {
          posRef.current = currentScroll % loopDistance;
        }

        posRef.current += speedPxPerSec * dt;
        if (posRef.current >= loopDistance) {
          posRef.current = posRef.current % loopDistance;
        }

        container.scrollLeft = posRef.current;
        lastWrittenScrollRef.current = container.scrollLeft;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [items.length, speedPxPerSec]);

  if (items.length === 0) return null;

  const copyIndices = Array.from({ length: halfCopies }, (_, idx) => idx);

  const renderHalf = (halfTag: "a" | "b") =>
    copyIndices.map((copyIdx) =>
      items.map((item, itemIdx) =>
        renderItem(item, `${halfTag}-c${copyIdx}-i${itemIdx}`, itemIdx)
      )
    );

  return (
    <div
      ref={containerRef}
      aria-label={ariaLabel}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && Date.now() - lastTouchTimeRef.current > 1200) {
          hoverPausedRef.current = true;
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") {
          hoverPausedRef.current = false;
        }
      }}
      onTouchStart={() => {
        lastTouchTimeRef.current = Date.now();
        hoverPausedRef.current = false;
        scrollPausedRef.current = true;
        clearResumeTimer();
      }}
      onTouchMove={() => {
        lastTouchTimeRef.current = Date.now();
        scrollPausedRef.current = true;
        clearResumeTimer();
      }}
      onTouchEnd={() => {
        lastTouchTimeRef.current = Date.now();
        scheduleResumeAfterScroll(750);
      }}
      onTouchCancel={() => {
        lastTouchTimeRef.current = Date.now();
        scheduleResumeAfterScroll(500);
      }}
      onWheel={() => {
        scheduleResumeAfterScroll(850);
      }}
      onScroll={() => {
        const container = containerRef.current;
        const loopDistance = loopDistanceRef.current;
        if (!container || loopDistance <= 0) return;

        const diffFromProgrammatic = Math.abs(container.scrollLeft - lastWrittenScrollRef.current);
        const isPaused =
          hoverPausedRef.current ||
          scrollPausedRef.current ||
          focusPausedRef.current;

        // Wrap smoothly if scrolled past half boundary
        if (container.scrollLeft >= loopDistance - 1) {
          const wrapped = container.scrollLeft % loopDistance;
          container.scrollLeft = wrapped;
          posRef.current = wrapped;
          lastWrittenScrollRef.current = wrapped;
        } else {
          posRef.current = container.scrollLeft;
        }

        // Detect manual scroll (scrollbar drag, trackpad momentum, mouse wheel, touch inertia)
        if (isPaused || diffFromProgrammatic > 4) {
          lastWrittenScrollRef.current = container.scrollLeft;
          clearScrollEventTimer();
          scrollEventTimerRef.current = window.setTimeout(() => {
            scheduleResumeAfterScroll(650);
          }, 80);
        }
      }}
      onFocusCapture={(e) => {
        try {
          if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) {
            focusPausedRef.current = true;
          }
        } catch {
          // Ignore selector errors on older browsers
        }
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          focusPausedRef.current = false;
        }
      }}
      className={cn(
        "overflow-x-auto scrollbar-none touch-pan-x",
        edgeFade &&
          "[mask-image:linear-gradient(to_right,transparent,black_14px,black_calc(100%-14px),transparent)]",
        className
      )}
    >
      <div className={cn("flex w-max flex-nowrap", trackClassName, gapClassName)}>
        <div
          ref={firstHalfRef}
          className={cn("flex shrink-0 flex-nowrap", trackClassName, gapClassName)}
        >
          {renderHalf("a")}
        </div>
        <div
          ref={secondHalfRef}
          className={cn("flex shrink-0 flex-nowrap", trackClassName, gapClassName)}
        >
          {renderHalf("b")}
        </div>
      </div>
    </div>
  );
}
