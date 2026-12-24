import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { useRevision } from '../services/live';
import { queryKeys } from '../lib/queryKeys';
import { useQueryUserId } from '../lib/queryProvider';

export function useActivity(clientId: string) {
  const userId = useQueryUserId();
  const queryClient = useQueryClient();
  const revision = useRevision();
  const activityKey = useMemo(() => queryKeys.activity(userId, clientId), [clientId, userId]);
  const statsKey = useMemo(() => queryKeys.workspaceStats(userId, clientId), [clientId, userId]);

  const activityQuery = useQuery({
    queryKey: activityKey,
    queryFn: () => api.activity(clientId),
    enabled: Boolean(clientId),
    staleTime: 30_000,
    // Activity descriptions are user workspace data and stay in memory only.
    meta: { persist: false },
  });
  const statsQuery = useQuery({
    queryKey: statsKey,
    queryFn: () => api.workspaceStats(clientId),
    enabled: Boolean(clientId),
    staleTime: 5 * 60_000,
    meta: { persist: true },
  });

  useEffect(() => {
    if (revision > 0) {
      void queryClient.invalidateQueries({ queryKey: activityKey });
      void queryClient.invalidateQueries({ queryKey: statsKey });
    }
  }, [activityKey, queryClient, revision, statsKey]);

  const reload = useCallback(async () => {
    await Promise.all([
      activityQuery.refetch({ throwOnError: true }),
      statsQuery.refetch({ throwOnError: true }),
    ]);
  }, [activityQuery.refetch, statsQuery.refetch]);
  const error = activityQuery.error ?? statsQuery.error;

  return {
    events: activityQuery.data ?? [],
    stats: statsQuery.data ?? null,
    loading: activityQuery.isLoading || statsQuery.isLoading,
    hasLoaded: activityQuery.data !== undefined && statsQuery.data !== undefined,
    error: error instanceof Error ? error.message : null,
    reload,
  };
}
