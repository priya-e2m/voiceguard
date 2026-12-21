import type {
  Client,
  ClientCreate,
  GuideUploadResponse,
  Review,
  Rule,
  Suggestion,
} from "../types/api";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(errorBody.detail || errorBody.error || "API request failed");
  }

  return response.json() as Promise<T>;
}

export const api = {
  listClients(): Promise<Client[]> {
    return request<Client[]>("/clients");
  },

  createClient(payload: ClientCreate): Promise<Client> {
    return request<Client>("/clients", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  uploadGuide(clientId: string, file: File): Promise<GuideUploadResponse> {
    const formData = new FormData();
    formData.append("file", file);
    return request<GuideUploadResponse>(`/clients/${clientId}/guides`, {
      method: "POST",
      body: formData,
    });
  },

  listClientRules(clientId: string): Promise<Rule[]> {
    return request<Rule[]>(`/clients/${clientId}/rules`);
  },

  createReview(clientId: string, draft: string): Promise<Review> {
    return request<Review>("/reviews", {
      method: "POST",
      body: JSON.stringify({ client_id: clientId, draft }),
    });
  },

  getReview(reviewId: string): Promise<Review> {
    return request<Review>(`/reviews/${reviewId}`);
  },

  listReviews(clientId?: string): Promise<Review[]> {
    const query = clientId ? `?client_id=${encodeURIComponent(clientId)}` : "";
    return request<Review[]>(`/reviews${query}`);
  },

  updateSuggestionStatus(
    suggestionId: string,
    status: "accepted" | "dismissed"
  ): Promise<Suggestion> {
    return request<Suggestion>(`/suggestions/${suggestionId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },

  finalizeReview(reviewId: string, finalDraft: string): Promise<Review> {
    return request<Review>(`/reviews/${reviewId}/finalize`, {
      method: "PATCH",
      body: JSON.stringify({ final_draft: finalDraft }),
    });
  },
};
