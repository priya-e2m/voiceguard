import { useEffect, useRef, useState } from 'react';

export interface SkeletonLoadingOptions {
  delayMs?: number;
  minVisibleMs?: number;
  timeoutMs?: number;
}

/** Delays the first skeleton, keeps a shown skeleton stable, and exposes a timeout for error UI. */
export function useSkeletonLoading(isLoading: boolean, {
  delayMs = 150,
  minVisibleMs = 300,
  timeoutMs = 15_000,
}: SkeletonLoadingOptions = {}) {
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const shownAt = useRef<number | null>(null);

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
