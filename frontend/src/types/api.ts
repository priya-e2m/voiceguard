export interface Client {
  id: string;
  name: string;
  industry: string;
  brand_voice: string;
  guide_status?: string;
  created_at: string;
}

export interface ClientCreate {
  name: string;
  industry: string;
  brand_voice: string;
}

export interface GuideUploadResponse {
  guide_id: string;
  status: string;
  chunks_count: number;
  rules_count: number;
}

export interface Rule {
  id: string;
  client_id: string;
  guide_id: string;
  rule_type: string;
  pattern: string;
  replacement: string | null;
  original_quote: string;
  severity: string;
}

export interface Suggestion {
  id: string;
  review_id: string;
  rule_id: string | null;
  source: "code" | "ai";
  issue_type: string;
  start_offset: number;
  end_offset: number;
  original_text: string;
  rule_quote: string;
  explanation: string;
  suggested_fix: string;
  status: "pending" | "accepted" | "dismissed";
}

export interface Review {
  id: string;
  client_id: string;
  original_draft: string;
  final_draft: string | null;
  status: "pending" | "finalized";
  created_at: string;
  finalized_at: string | null;
  warnings: string[];
  suggestions: Suggestion[];
  cached?: boolean;
}

export type DraftStatus = "draft" | "in_review" | "finalized" | "archived";

export interface Draft {
  id: string;
  client_id: string;
  title: string;
  content: string;
  status: DraftStatus;
  current_version: number;
  version_count?: number;
  current_text?: string;
  score: number | null;
  last_reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  review_count: number;
  word_count: number;
  char_count: number;
}

export interface DraftVersion {
  id: string;
  draft_id: string;
  version_number: number;
  content: string;
  note: string;
  author: string;
  score: number | null;
  created_at: string;
  review_id?: string | null;
}

export type ActivityEventType =
  | "draft_created"
  | "draft_updated"
  | "review_run"
  | "rewrite_applied"
  | "draft_finalized"
  | "draft_archived"
  | "draft_restored"
  | "version_restored"
  | "guide_uploaded";

export interface ActivityEvent {
  id: string;
  client_id: string;
  draft_id?: string | null;
  draft_title?: string | null;
  type: ActivityEventType;
  actor: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
  created_at: string;
}

export interface WorkspaceStats {
  client_id: string;
  total_drafts: number;
  active_drafts: number;
  in_review_drafts: number;
  finalized_drafts: number;
  archived_drafts: number;
  average_score: number | null;
  total_reviews: number;
  top_issue_types: { issue_type: string; count: number }[];
  score_trend: { date: string; score: number }[];
}

export type IngestionStepKey =
  | "uploaded"
  | "text_extracted"
  | "chunked"
  | "embedded"
  | "vectors_stored"
  | "rules_extracted"
  | "ready";

export type IngestionStepState = "waiting" | "running" | "done" | "failed" | "skipped";

export interface IngestionStep {
  key?: IngestionStepKey;
  name?: string;
  label?: string;
  state?: IngestionStepState;
  status?: IngestionStepStatus;
  detail?: string | null;
  error?: string | null;
  duration_ms?: number;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface IngestionStatus {
  guide_id: string;
  client_id: string;
  filename: string;
  version: number;
  status: "processing" | "ready" | "failed";
  progress: number;
  steps: IngestionStep[];
  error?: string;
}

export interface GuideChunk {
  id: string;
  guide_id?: string;
  section_title?: string;
  content: string;
  chunk_index: number;
  embedding_status?: "embedded" | "pending" | "failed";
  token_count?: number;
}

export interface RetrievalMatch {
  chunk_id: string;
  guide_id?: string;
  chunk_index?: number;
  section_title?: string;
  content: string;
  similarity?: number;
  score?: number;
}

export type IngestionStepStatus = "pending" | "running" | "completed" | "failed";

export interface IngestionJob {
  id: string;
  guide_id: string;
  client_id: string;
  status: "pending" | "running" | "completed" | "failed";
  current_step?: string | null;
  steps: IngestionStep[];
  error?: string | null;
  created_at: string;
  updated_at: string;
}

export interface GuideVersion {
  id: string;
  client_id: string;
  filename: string;
  version: number;
  status: string;
  chunks_count: number;
  rules_count: number;
  created_at: string;
  active?: boolean;
}
