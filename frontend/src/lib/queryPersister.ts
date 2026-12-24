import { del, get, keys, set, createStore } from "idb-keyval";
import type { Persister, PersistedClient } from "@tanstack/react-query-persist-client";

const database = createStore("voiceguard-query-cache", "users");
const memoryFallback = new Map<string, PersistedClient>();

/** Query keys are user-scoped. Keep only explicitly marked safe server data. */
export function shouldPersistQuery(query: {
  queryKey: readonly unknown[];
  meta?: Record<string, unknown>;
  state: { status: string };
}): boolean {
  if (query.meta?.persist !== true || query.state.status !== "success") return false;
  const key = query.queryKey.map((part) => String(part).toLowerCase());
  const excluded = ["auth", "token", "session", "draft", "editor", "ingestion", "rate-limit", "review", "history"];
  return !key.some((part) => excluded.some((word) => part.includes(word)));
}

export function userCacheKey(userId: string, buster: string): string {
  return `voiceguard:query-cache:${encodeURIComponent(userId)}:${encodeURIComponent(buster)}`;
}

/** TanStack persist-client compatible IndexedDB persister with a memory fallback. */
export function createUserPersister(userId: string, buster: string): Persister {
  const key = userCacheKey(userId, buster);
  return {
    async persistClient(client) {
      try {
        await set(key, client, database);
        memoryFallback.delete(key);
      } catch {
        memoryFallback.set(key, client);
      }
    },
    async restoreClient() {
      try {
        const cached = await get<PersistedClient | undefined>(key, database);
        if (cached) return cached;
      } catch {
        // IndexedDB may be unavailable in private mode or after quota errors.
      }
      return memoryFallback.get(key);
    },
    async removeClient() {
      memoryFallback.delete(key);
      try {
        await del(key, database);
      } catch {
        // The in-memory copy is already gone.
      }
    },
  };
}

/** Clears a user's persisted data for every app version known in this session. */
export async function clearUserPersistedCaches(userId: string, busters: string[]): Promise<void> {
  await Promise.all(busters.map(async (buster) => {
    const key = userCacheKey(userId, buster);
    memoryFallback.delete(key);
    try {
      await del(key, database);
    } catch {
      // Storage may be unavailable. The active in-memory QueryClient must also be cleared.
    }
  }));
}

export async function clearAllUserPersistedCaches(userId: string): Promise<void> {
  const prefix = `voiceguard:query-cache:${encodeURIComponent(userId)}:`;
  for (const key of memoryFallback.keys()) {
    if (key.startsWith(prefix)) memoryFallback.delete(key);
  }
  try {
    const storedKeys = await keys(database);
    await Promise.all(storedKeys
      .filter((key): key is string => typeof key === "string" && key.startsWith(prefix))
      .map((key) => del(key, database)));
  } catch {
    // Cache removal still applies to the active QueryClient in the provider.
  }
}
