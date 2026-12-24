/** Central query keys. Every private key is scoped to the authenticated user. */
export const queryKeys = {
  user: (userId: string) => ["user", userId] as const,
  clients: (userId: string) => ["user", userId, "clients"] as const,
  client: (userId: string, clientId: string) => ["user", userId, "client", clientId] as const,
  drafts: (userId: string, clientId: string) => ["user", userId, "client", clientId, "drafts"] as const,
  draft: (userId: string, clientId: string, draftId: string) => ["user", userId, "client", clientId, "draft", draftId] as const,
  draftVersions: (userId: string, clientId: string, draftId: string) => ["user", userId, "client", clientId, "draft", draftId, "versions"] as const,
  rules: (userId: string, clientId: string) => ["user", userId, "client", clientId, "rules"] as const,
  guides: (userId: string, clientId: string) => ["user", userId, "client", clientId, "guides"] as const,
  workspaceStats: (userId: string, clientId: string) => ["user", userId, "client", clientId, "workspace-stats"] as const,
  activity: (userId: string, clientId: string) => ["user", userId, "client", clientId, "activity"] as const,
  history: (userId: string, clientId?: string) => ["user", userId, "history", clientId ?? "all"] as const,
} as const;

export type QueryKeys = typeof queryKeys;
