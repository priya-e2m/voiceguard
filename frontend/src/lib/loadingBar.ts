import { useSyncExternalStore } from 'react';

export type LoadingBarSnapshot = { activeCount: number; hasError: boolean; cycle: number };

let snapshot: LoadingBarSnapshot = { activeCount: 0, hasError: false, cycle: 0 };
const listeners = new Set<() => void>();
const requests = new Set<symbol>();
const sources = new Map<string, number>();

function publish(error = false) {
  const activeCount = requests.size + [...sources.values()].reduce((sum, count) => sum + count, 0);
  const began = snapshot.activeCount === 0 && activeCount > 0;
  const hasError = began ? false : snapshot.hasError || error;
  if (activeCount === snapshot.activeCount && hasError === snapshot.hasError) return;
  snapshot = {
    activeCount,
    hasError,
    cycle: snapshot.cycle + (began ? 1 : 0),
  };
  listeners.forEach((listener) => listener());
}

export function beginLoading(): (failed?: boolean) => void {
  const token = Symbol('loading-request');
  requests.add(token);
  publish();
  let ended = false;
  return (failed = false) => {
    if (ended) return;
    ended = true;
    requests.delete(token);
    publish(failed);
  };
}

export function trackLoading<T>(task: () => T | Promise<T>): Promise<T> {
  const finish = beginLoading();
  try {
    return Promise.resolve(task()).then(
      (value) => { finish(); return value; },
      (error) => { finish(true); throw error; },
    );
  } catch (error) {
    finish(true);
    return Promise.reject(error);
  }
}

export function setLoadingSource(source: string, count: number) {
  if (count > 0) sources.set(source, count);
  else sources.delete(source);
  publish();
}

export function useLoadingBar(): LoadingBarSnapshot {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => snapshot,
    () => ({ activeCount: 0, hasError: false, cycle: 0 }),
  );
}
