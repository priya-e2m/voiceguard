import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ db: {}, records: new Map<string, unknown>(), failStorage: false }));
vi.mock("idb-keyval", () => ({
  createStore: () => mocks.db,
  set: async (key: string, value: unknown) => {
    if (mocks.failStorage) throw new Error("IndexedDB unavailable");
    mocks.records.set(key, value);
  },
  get: async (key: string) => {
    if (mocks.failStorage) throw new Error("IndexedDB unavailable");
    return mocks.records.get(key);
  },
  keys: async () => [...mocks.records.keys()],
  del: async (key: string) => {
    if (mocks.failStorage) throw new Error("IndexedDB unavailable");
    mocks.records.delete(key);
  },
}));

import { clearAllUserPersistedCaches, createUserPersister, shouldPersistQuery, userCacheKey } from "./queryPersister";
import { LIST_STALE_TIME, QUERY_CACHE_MAX_AGE, createQueryClient, createQueryPersistence } from "./queryClient";
import { queryKeys } from "./queryKeys";

const snapshot = {
  timestamp: 1,
  buster: "1.0.0",
  clientState: { mutations: [], queries: [] },
};

describe("user-scoped query cache", () => {
  beforeEach(() => {
    mocks.records.clear();
    mocks.failStorage = false;
  });

  it("creates distinct cache namespaces per user and app version", () => {
    expect(userCacheKey("user/a", "1.0")).not.toBe(userCacheKey("user/b", "1.0"));
    expect(userCacheKey("user/a", "1.0")).not.toBe(userCacheKey("user/a", "2.0"));
    expect(queryKeys.clients("a")).not.toEqual(queryKeys.clients("b"));
  });

  it("persists and restores the active user's snapshot", async () => {
    const alice = createUserPersister("alice", "1.0.0");
    const bob = createUserPersister("bob", "1.0.0");
    await alice.persistClient(snapshot);
    expect(await alice.restoreClient()).toEqual(snapshot);
    expect(await bob.restoreClient()).toBeUndefined();
  });

  it("clears one user's stored snapshots without affecting another account", async () => {
    const alice = createUserPersister("alice", "1.0.0");
    const bob = createUserPersister("bob", "1.0.0");
    await alice.persistClient(snapshot);
    await bob.persistClient(snapshot);
    await clearAllUserPersistedCaches("alice");
    expect(await alice.restoreClient()).toBeUndefined();
    expect(await bob.restoreClient()).toEqual(snapshot);
  });

  it("falls back to memory when IndexedDB fails and removes both copies", async () => {
    const persister = createUserPersister("alice", "1.0.0");
    mocks.failStorage = true;
    await persister.persistClient(snapshot);
    expect(await persister.restoreClient()).toEqual(snapshot);
    await persister.removeClient();
    expect(await persister.restoreClient()).toBeUndefined();
  });

  it("only persists successful queries explicitly marked safe", () => {
    const query = (key: unknown[], meta: Record<string, unknown> | undefined, status = "success") =>
      shouldPersistQuery({ queryKey: key, meta, state: { status } });
    expect(query(["user", "alice", "clients"], { persist: true })).toBe(true);
    expect(query(["user", "alice", "clients"], undefined)).toBe(false);
    expect(query(["user", "alice", "editor"], { persist: true })).toBe(false);
    expect(query(["user", "alice", "draft", "draft-id"], { persist: true })).toBe(false);
    expect(query(["user", "alice", "ingestion", "id"], { persist: true })).toBe(false);
    expect(query(["user", "alice", "clients"], { persist: true }, "pending")).toBe(false);
  });

  it("uses the requested freshness and garbage collection defaults", () => {
    const queryClient = createQueryClient();
    expect(queryClient.getDefaultOptions().queries?.staleTime).toBe(LIST_STALE_TIME);
    expect(queryClient.getDefaultOptions().queries?.gcTime).toBe(QUERY_CACHE_MAX_AGE);
    expect(createQueryPersistence("alice").buster).toBe("1.0.0");
  });
});
