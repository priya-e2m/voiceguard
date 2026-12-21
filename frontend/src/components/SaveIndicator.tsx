import { CheckCircle2, CloudOff, Loader2 } from 'lucide-react';
import type { SaveStatus } from '../hooks/useAutosave';

interface SaveIndicatorProps {
  status: SaveStatus;
  lastSavedAt: string | null;
}

export function SaveIndicator({ status, lastSavedAt }: SaveIndicatorProps) {
  if (status === 'saving') {
    return (
      <span className="save-indicator saving">
        <Loader2 size={12} className="spin" /> Saving…
      </span>
    );
  }
  if (status === 'dirty') {
    return <span className="save-indicator dirty">Unsaved changes</span>;
  }
  if (status === 'offline') {
    return (
      <span className="save-indicator offline" title="Saved locally in browser">
        <CloudOff size={12} /> Saved locally
      </span>
    );
  }
  if (status === 'saved' && lastSavedAt) {
    return (
      <span className="save-indicator saved">
        <CheckCircle2 size={12} /> Saved {new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </span>
    );
  }
  return (
    <span className="save-indicator idle">
      <span className="live-dot" /> Autosave on
    </span>
  );
}
