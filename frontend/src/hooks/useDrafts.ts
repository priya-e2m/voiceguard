import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Draft, type DraftStatus } from '../services/api';
import { useRevision } from '../services/live';
import { queryKeys } from '../lib/queryKeys';
import { useQueryUserId } from '../lib/queryProvider';

export function useDrafts(clientId: string) {
  const userId = useQueryUserId();
  const queryClient = useQueryClient();
  const revision = useRevision();
  const key = useMemo(() => queryKeys.drafts(userId, clientId), [clientId, userId]);
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.drafts(clientId, true),
    enabled: Boolean(clientId),
    staleTime: 30_000,
    // Draft text must stay in memory and is deliberately excluded from persisted storage.
    meta: { persist: false },
  });

  useEffect(() => {
    if (revision > 0) void queryClient.invalidateQueries({ queryKey: key });
  }, [key, queryClient, revision]);

  const reload = useCallback(async () => {
    await query.refetch({ throwOnError: true });
  }, [query.refetch]);

  const createDraft = useCallback(async (title: string, content = '') => {
    const created = await api.createDraft(clientId, { title, content });
    queryClient.setQueryData<Draft[]>(key, (prev) => [created, ...(prev ?? [])]);
    return created;
  }, [clientId, key, queryClient]);

  const updateDraft = useCallback(async (
    draftId: string,
    patch: { title?: string; content?: string; status?: DraftStatus; score?: number | null; note?: string },
  ) => {
    const updated = await api.updateDraft(clientId, draftId, patch);
    queryClient.setQueryData<Draft[]>(key, (prev) => prev?.map((draft) => draft.id === draftId ? updated : draft));
    return updated;
  }, [clientId, key, queryClient]);

  const archiveDraft = useCallback(async (draftId: string) => {
    const updated = await api.archiveDraft(clientId, draftId);
    queryClient.setQueryData<Draft[]>(key, (prev) => prev?.map((draft) => draft.id === draftId ? updated : draft));
    return updated;
  }, [clientId, key, queryClient]);

  const unarchiveDraft = useCallback(async (draftId: string) => {
    const updated = await api.unarchiveDraft(clientId, draftId);
    queryClient.setQueryData<Draft[]>(key, (prev) => prev?.map((draft) => draft.id === draftId ? updated : draft));
    return updated;
  }, [clientId, key, queryClient]);

  return {
    drafts: query.data ?? [],
    loading: query.isLoading,
    hasLoaded: query.data !== undefined,
    error: query.error instanceof Error ? query.error.message : null,
    reload,
    createDraft,
    updateDraft,
    archiveDraft,
    unarchiveDraft,
  };
}
