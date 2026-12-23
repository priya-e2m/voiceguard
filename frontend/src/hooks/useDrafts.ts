import {useRevision} from '../services/live';
import { useCallback, useEffect, useState } from 'react';
import { api, type Draft, type DraftStatus } from '../services/api';

export function useDrafts(clientId: string) {
  const revision=useRevision();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.drafts(clientId, true);
      setDrafts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load drafts');
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void reload();
  }, [reload,revision]);

  const createDraft = useCallback(
    async (title: string, content = '') => {
      const created = await api.createDraft(clientId, { title, content });
      setDrafts((prev) => [created, ...prev]);
      return created;
    },
    [clientId]
  );

  const updateDraft = useCallback(
    async (
      draftId: string,
      patch: { title?: string; content?: string; status?: DraftStatus; score?: number | null; note?: string }
    ) => {
      const updated = await api.updateDraft(clientId, draftId, patch);
      setDrafts((prev) => prev.map((d) => (d.id === draftId ? updated : d)));
      return updated;
    },
    [clientId]
  );

  const archiveDraft = useCallback(
    async (draftId: string) => {
      const updated = await api.archiveDraft(clientId, draftId);
      setDrafts((prev) => prev.map((d) => (d.id === draftId ? updated : d)));
      return updated;
    },
    [clientId]
  );

  const unarchiveDraft = useCallback(
    async (draftId: string) => {
      const updated = await api.unarchiveDraft(clientId, draftId);
      setDrafts((prev) => prev.map((d) => (d.id === draftId ? updated : d)));
      return updated;
    },
    [clientId]
  );

  return {
    drafts,
    loading,
    error,
    reload,
    createDraft,
    updateDraft,
    archiveDraft,
    unarchiveDraft,
  };
}
