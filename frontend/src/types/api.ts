export interface Client {
  id: string;
  name: string;
  industry: string;
  brand_voice: string;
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
}
