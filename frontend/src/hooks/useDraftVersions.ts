import {useRevision} from '../services/live';
import { useCallback, useEffect, useState } from 'react';
import { api, type DraftVersion } from '../services/api';
import type { DiffPart } from '../lib/diff';

export function useDraftVersions(clientId: string, draftId: string) {
  const revision=useRevision();
  const [versions, setVersions] = useState<DraftVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [diff, setDiff] = useState<DiffPart[] | null>(null);

  const reload = useCallback(async () => {
    if (!clientId || !draftId) return;
    setLoading(true);
    try {
      const data = await api.draftVersions(clientId, draftId);
      setVersions(data);
    } finally {
      setLoading(false);
    }
  }, [clientId, draftId]);

  useEffect(() => {
    void reload();
  }, [reload,revision]);

  const compareVersions = useCallback(
    async (fromVersion: number, toVersion: number) => {
      const parts = await api.versionDiff(clientId, draftId, fromVersion, toVersion);
      setDiff(parts);
      return parts;
    },
    [clientId, draftId]
  );

  const restoreVersion = useCallback(
    async (versionNumber: number) => {
      const restored = await api.restoreVersion(clientId, draftId, versionNumber);
      await reload();
      return restored;
    },
    [clientId, draftId, reload]
  );

  return {
    versions,
    loading,
    diff,
    setDiff,
    reload,
    compareVersions,
    restoreVersion,
  };
}
