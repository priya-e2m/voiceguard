import { QueryClient } from "@tanstack/react-query";
import packageJson from "../../package.json";
import { createUserPersister, shouldPersistQuery } from "./queryPersister";

export const APP_CACHE_BUSTER = packageJson.version;
export const QUERY_CACHE_MAX_AGE = 24 * 60 * 60 * 1000;
export const LIST_STALE_TIME = 30 * 1000;
export const REFERENCE_DATA_STALE_TIME = 5 * 60 * 1000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: LIST_STALE_TIME,
        gcTime: QUERY_CACHE_MAX_AGE,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        retry: 1,
      },
    },
  });
}

export function createQueryPersistence(userId: string) {
  return {
    persister: createUserPersister(userId, APP_CACHE_BUSTER),
    buster: APP_CACHE_BUSTER,
    maxAge: QUERY_CACHE_MAX_AGE,
    dehydrateOptions: {
      shouldDehydrateQuery: shouldPersistQuery,
    },
  } as const;
}
