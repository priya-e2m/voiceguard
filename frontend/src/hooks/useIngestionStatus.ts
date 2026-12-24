import {useRevision} from '../services/live';
import { useCallback, useEffect, useState } from 'react';
import { api, type IngestionStatus, type IngestionStepKey } from '../services/api';
import { setLoadingSource } from '../lib/loadingBar';

export function useIngestionStatus(clientId: string, guideId: string | null) {
  const revision=useRevision();
  const [ingestion, setIngestion] = useState<IngestionStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoadingSource('ingestion', ingestion?.status === 'processing' ? 1 : 0);
  }, [ingestion?.status]);
  useEffect(() => () => setLoadingSource('ingestion', 0), []);

  const fetchStatus = useCallback(async () => {
    if (!clientId || !guideId) return;
    setLoading(true);
    try {
      const data = await api.getIngestionStatus(clientId, guideId);
      setIngestion(data as unknown as IngestionStatus);
      setError(null);
    } catch (err) {
      setIngestion(null);
      setError(err instanceof Error ? err.message : 'Failed to load ingestion status');
    } finally {
      setLoading(false);
    }
  }, [clientId, guideId]);

  useEffect(() => {
    setIngestion(null);setError(null);
    void fetchStatus();
  }, [fetchStatus,revision]);

  useEffect(() => {
    if (!clientId || !guideId || ingestion?.status !== 'processing') return;
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [clientId, guideId, ingestion?.status, fetchStatus]);

  const retryStep = useCallback(
    async (stepKey: IngestionStepKey) => {
      if (!clientId || !guideId) return;
      setLoading(true);
      try {
        const updated = await api.retryIngestion(clientId, guideId, stepKey);
        setIngestion(updated as unknown as IngestionStatus);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to retry step');
      } finally {
        setLoading(false);
      }
    },
    [clientId, guideId]
  );

  return { ingestion, loading, error, refresh: fetchStatus, retryStep };
}
