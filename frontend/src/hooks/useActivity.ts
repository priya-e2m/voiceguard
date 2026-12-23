import {useRevision} from '../services/live';
import { useCallback, useEffect, useState } from 'react';
import { api, type ActivityEvent, type WorkspaceStats } from '../services/api';

export function useActivity(clientId: string) {
  const revision=useRevision();
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [stats, setStats] = useState<WorkspaceStats | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    try {
      const [activityData, statsData] = await Promise.all([
        api.activity(clientId),
        api.workspaceStats(clientId),
      ]);
      setEvents(activityData);
      setStats(statsData);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void reload();
  }, [reload,revision]);

  return { events, stats, loading, reload };
}
