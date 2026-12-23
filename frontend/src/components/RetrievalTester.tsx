import { useState } from 'react';
import { Search } from 'lucide-react';
import { api, type RetrievalMatch } from '../services/api';

interface RetrievalTesterProps {
  clientId: string;
}

export function RetrievalTester({ clientId }: RetrievalTesterProps) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<RetrievalMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  async function handleTest(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.testRetrieval(clientId, trimmed);
      setMatches(res.slice(0, 3));
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retrieval test failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="guidebox" style={{ padding: 16 }}>
      <div style={{ marginBottom: 10 }}>
        <strong style={{ fontSize: 14 }}>Retrieval tester</strong>
        <p className="sub" style={{ margin: '2px 0 0', fontSize: 12 }}>
          Test semantic search against indexed brand guide chunks (top 3 matches).
        </p>
      </div>

      <form onSubmit={(e) => void handleTest(e)} style={{ display: 'flex', gap: 8 }}>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. Can we say miracle serum?"
          style={{ flex: 1 }}
        />
        <button type="submit" className="primary" disabled={loading || !query.trim()}>
          <Search size={14} /> {loading ? 'Searching…' : 'Test retrieval'}
        </button>
      </form>

      {error && (
        <p style={{ color: '#dc2626', fontSize: 12, marginTop: 8, marginBottom: 0 }}>{error}</p>
      )}

      {hasSearched && !loading && matches.length === 0 && !error && (
        <p className="sub" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
          No matching chunks found.
        </p>
      )}

      {matches.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
          {matches.map((m, idx) => (
            <div
              key={m.chunk_id || idx}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid rgba(128, 128, 128, 0.2)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <strong style={{ fontSize: 13 }}>{m.section_title || `Chunk #${idx + 1}`}</strong>
                <span className="metric" style={{ fontSize: 12 }}>
                  <b>{Math.round((m.similarity ?? m.score ?? 0) * 100)}%</b> match
                </span>
              </div>
              <p className="sub" style={{ margin: 0, fontSize: 12, lineHeight: 1.45 }}>
                {m.content}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
