import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { dehydrate } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { queryKeys } from "./queryKeys";
import {
  APP_CACHE_BUSTER,
  createQueryClient,
  createQueryPersistence,
} from "./queryClient";
import { clearAllUserPersistedCaches, shouldPersistQuery } from "./queryPersister";
import { setLoadingSource } from "./loadingBar";

const QueryUserContext = createContext<string | null>(null);
type UserQueryProviderProps = { userId: string; children: ReactNode };
type ActiveCache = ReturnType<typeof createUserCache>;
const activeCaches = new Map<string, ActiveCache>();

function QueryLoadingBridge() {
  const fetching = useIsFetching();
  const mutating = useIsMutating();
  useEffect(() => {
    setLoadingSource('tanstack', fetching + mutating ? 1 : 0);
  }, [fetching, mutating]);
  useEffect(() => () => setLoadingSource('tanstack', 0), []);
  return null;
}

function createUserCache(userId: string) {
  return { userId, client: createQueryClient(), ...createQueryPersistence(userId) };
}

/** Wrap authenticated routes so persisted query data is isolated by Supabase user ID. */
export function UserQueryProvider({ userId, children }: UserQueryProviderProps) {
  const cache = useMemo(() => createUserCache(userId), [userId]);
  const previousUserId = useRef<string | null>(null);
  const previousCache = useRef<ActiveCache | null>(null);

  useEffect(() => {
    const previous = previousUserId.current;
    if (previous && previous !== userId) {
      previousCache.current?.client.clear();
      void previousCache.current?.persister.removeClient();
      void clearAllUserPersistedCaches(previous);
    }
    previousUserId.current = userId;
    previousCache.current = cache;
    activeCaches.set(userId, cache);
    return () => {
      if (activeCaches.get(userId) === cache) activeCaches.delete(userId);
    };
  }, [cache, userId]);

  return (
    <QueryUserContext.Provider value={userId}>
      <PersistQueryClientProvider
        client={cache.client}
        persistOptions={{
          persister: cache.persister,
          buster: cache.buster,
          maxAge: cache.maxAge,
          dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery },
        }}
      >
        <QueryLoadingBridge />
        {children}
      </PersistQueryClientProvider>
    </QueryUserContext.Provider>
  );
}

export function useQueryUserId(): string {
  const userId = useContext(QueryUserContext);
  if (!userId) throw new Error("useQueryUserId must be used inside UserQueryProvider");
  return userId;
}

/** Clear a user's full cache on logout/deletion, or one client's keys after deletion. */
export async function clearQueryCachesForUser(userId: string, clientId?: string): Promise<void> {
  const cache = activeCaches.get(userId);
  if (clientId) {
    cache?.client.removeQueries({ queryKey: queryKeys.client(userId, clientId) });
    if (cache) {
      cache.client.setQueryData<ClientDirectoryRow[]>(queryKeys.clients(userId), (rows) =>
        rows?.filter((row) => row.id !== clientId));
      await cache.persister.persistClient({
        timestamp: Date.now(),
        buster: APP_CACHE_BUSTER,
        clientState: dehydrate(cache.client, { shouldDehydrateQuery: shouldPersistQuery }),
      });
    }
    return;
  }
  cache?.client.clear();
  await clearAllUserPersistedCaches(userId);
}

type ClientDirectoryRow = { id: string };

