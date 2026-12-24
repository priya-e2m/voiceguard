import { useEffect, useRef, useState } from 'react';

export interface SkeletonLoadingOptions {
  delayMs?: number;
  minVisibleMs?: number;
  timeoutMs?: number;
}

/** Keeps an initial skeleton stable and exposes a timeout for reserved error UI. */
export function useSkeletonLoading(isLoading: boolean, {
  delayMs = 0,
  minVisibleMs = 300,
  timeoutMs = 30_000,
}: SkeletonLoadingOptions = {}) {
  const [showSkeleton, setShowSkeleton] = useState(() => isLoading && delayMs === 0);
  const [timedOut, setTimedOut] = useState(false);
  const shownAt = useRef<number | null>(isLoading && delayMs === 0 ? Date.now() : null);

  useEffect(() => {
    if (!isLoading) {
      if (shownAt.current === null) {
        setShowSkeleton(false);
        return;
      }
      const remaining = Math.max(0, minVisibleMs - (Date.now() - shownAt.current));
      const hide = window.setTimeout(() => {
        shownAt.current = null;
        setShowSkeleton(false);
      }, remaining);
      return () => window.clearTimeout(hide);
    }

    setTimedOut(false);
    let revealed = false;
    const reveal = window.setTimeout(() => {
      revealed = true;
      shownAt.current = Date.now();
      setShowSkeleton(true);
    }, delayMs);
    const timeout = window.setTimeout(() => {
      setTimedOut(true);
      window.clearTimeout(reveal);
      shownAt.current = null;
      setShowSkeleton(false);
    }, timeoutMs);
    return () => {
      window.clearTimeout(reveal);
      window.clearTimeout(timeout);
    };
  }, [isLoading, delayMs, minVisibleMs, timeoutMs]);

  return { showSkeleton, timedOut };
}
