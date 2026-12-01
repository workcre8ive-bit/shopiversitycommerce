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
  const touchPausedRef = React.useRef<boolean>(false);
  const focusPausedRef = React.useRef<boolean>(false);
  const resumeTimerRef = React.useRef<number | null>(null);

  const clearResumeTimer = React.useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const pauseTemporarily = React.useCallback(
    (delayMs = 1100) => {
      touchPausedRef.current = true;
      clearResumeTimer();
      resumeTimerRef.current = window.setTimeout(() => {
        touchPausedRef.current = false;
        resumeTimerRef.current = null;
      }, delayMs);
    },
    [clearResumeTimer]
  );

  React.useEffect(() => {
    return () => {
      clearResumeTimer();
    };
  }, [clearResumeTimer]);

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
        touchPausedRef.current ||
        focusPausedRef.current;

      if (container && loopDistance > 0 && !isPaused) {
        const currentScroll = container.scrollLeft;
        if (Math.abs(currentScroll - lastWrittenScrollRef.current) > 2) {
          posRef.current = currentScroll;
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
      onMouseEnter={() => {
        hoverPausedRef.current = true;
      }}
      onMouseLeave={() => {
        hoverPausedRef.current = false;
      }}
      onTouchStart={() => {
        touchPausedRef.current = true;
        clearResumeTimer();
      }}
      onTouchEnd={() => {
        pauseTemporarily(1100);
      }}
      onTouchCancel={() => {
        pauseTemporarily(800);
      }}
      onWheel={(e) => {
        if (Math.abs(e.deltaX) > 0 || e.shiftKey) {
          pauseTemporarily(1100);
        }
      }}
      onScroll={() => {
        const container = containerRef.current;
        const loopDistance = loopDistanceRef.current;
        if (!container || loopDistance <= 0) return;
        const isPaused =
          hoverPausedRef.current ||
          touchPausedRef.current ||
          focusPausedRef.current;
        if (isPaused) {
          if (container.scrollLeft >= loopDistance - 1) {
            const wrapped = container.scrollLeft % loopDistance;
            container.scrollLeft = wrapped;
            posRef.current = wrapped;
            lastWrittenScrollRef.current = wrapped;
          } else {
            posRef.current = container.scrollLeft;
            lastWrittenScrollRef.current = container.scrollLeft;
          }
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
