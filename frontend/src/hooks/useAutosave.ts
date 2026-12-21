import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'offline';

interface UseAutosaveOptions {
  storageKey: string;
  value: string;
  enabled?: boolean;
  delayMs?: number;
  onSave: (val: string) => Promise<void> | void;
}

export function useAutosave({
  storageKey,
  value,
  enabled = true,
  delayMs = 1500,
  onSave,
}: UseAutosaveOptions) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const lastSavedValue = useRef<string>(value);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  // Reset baseline when switching drafts
  useEffect(() => {
    lastSavedValue.current = value;
    setStatus('idle');
  }, [storageKey]);

  const flush = useCallback(async () => {
    if (!enabled) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ content: value, savedAt: new Date().toISOString() }));
    } catch {
      // Ignore storage quota errors
    }
    setStatus('saving');
    try {
      await onSaveRef.current(value);
      lastSavedValue.current = value;
      setLastSavedAt(new Date().toISOString());
      setStatus('saved');
    } catch {
      setStatus('offline');
    }
  }, [enabled, storageKey, value]);

  useEffect(() => {
    if (!enabled) return;
    if (value === lastSavedValue.current) return;

    setStatus('dirty');
    const timer = window.setTimeout(() => {
      void flush();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [value, enabled, delayMs, flush]);

  return {
    status,
    isDirty: status === 'dirty' || status === 'saving',
    lastSavedAt,
    flush,
  };
}
