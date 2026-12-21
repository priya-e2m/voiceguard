import { useEffect, useState } from 'react';
import { Check, Clock3, Eye, RotateCcw, Sparkles, X } from 'lucide-react';
import { api, demoReview, type Client, type Draft, type DraftVersion, type Review, type Suggestion } from '../services/api';
import { useDraftVersions } from '../hooks/useDraftVersions';
import { useAutosave } from '../hooks/useAutosave';
import { brandScore } from '../lib/score';
import { SaveIndicator } from './SaveIndicator';
import { VersionList } from './VersionList';
import { VersionDiff } from './VersionDiff';

interface DraftWorkspaceViewProps {
  client: Client;
  draftId: string;
  onBackToWorkspace: () => void;
  onNotify: (msg: string) => void;
}

export function DraftWorkspaceView({
  client,
  draftId,
  onBackToWorkspace,
  onNotify,
}: DraftWorkspaceViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [content, setContent] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [viewingVersion, setViewingVersion] = useState<DraftVersion | null>(null);
  const [compareFrom, setCompareFrom] = useState<number | null>(null);

  const { versions, diff, setDiff, reload: reloadVersions, compareVersions, restoreVersion } =
    useDraftVersions(client.id, draftId);

  useEffect(() => {
    let active = true;
    api
      .draft(client.id, draftId)
      .then((d) => {
        if (!active) return;
        setDraft(d);
        setContent(d.content);
        setReview(null);
        setViewingVersion(null);
      })
      .catch(() => onNotify('Could not load draft'));
    return () => {
      active = false;
    };
  }, [client.id, draftId, onNotify]);

  const { status: saveStatus, isDirty, lastSavedAt, flush } = useAutosave({
    storageKey: `vg-draft-${client.id}-${draftId}`,
    value: content,
    enabled: Boolean(draft) && !viewingVersion,
    delayMs: 1500,
    onSave: async (val) => {
      if (!draft) return;
      const updated = await api.updateDraft(client.id, draft.id, { content: val });
      setDraft(updated);
      void reloadVersions();
    },
  });

  // Unsaved-changes guard on browser close/refresh
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  function handleBack() {
    if (isDirty && !window.confirm('You have unsaved changes. Leave this draft?')) {
      return;
    }
    onBackToWorkspace();
  }

  async function runReview() {
    if (!draft) return;
    await flush();
    const r = demoReview(client.id, content);
    setReview(r);
    const score = brandScore(r.suggestions);
    const updated = await api.updateDraft(client.id, draft.id, {
      status: 'in_review',
      score,
      note: 'Ran brand voice review',
    });
    setDraft(updated);
    onNotify('Brand voice review complete');
  }

  function applySuggestion(s: Suggestion, action: 'accepted' | 'dismissed') {
    if (!review) return;
    let nextContent = content;
    if (action === 'accepted' && s.original_text) {
      nextContent = content.replace(s.original_text, s.suggested_fix);
      setContent(nextContent);
    }
    const nextSuggestions = review.suggestions.map((x) =>
      x.id === s.id ? { ...x, status: action } : x
    );
    setReview({ ...review, final_draft: nextContent, suggestions: nextSuggestions });
  }

  async function handleRestoreVersion(versionNumber: number) {
    if (!draft) return;
    const restored = await restoreVersion(versionNumber);
    setDraft(restored);
    setContent(restored.content);
    setViewingVersion(null);
    setDiff(null);
    onNotify(`Restored to v${versionNumber}`);
  }

  if (!draft) {
    return (
      <section className="content">
        <div className="empty-state">Loading draft…</div>
      </section>
    );
  }

  const hasReview = Boolean(review) || draft.score !== null;
  const displayScore = review ? brandScore(review.suggestions) : draft.score;
  const overLimit = Boolean(client.max_length && content.length > client.max_length);

  return (
    <section className="content review">
      <div className="draft-breadcrumbs">
        <button className="quiet" onClick={handleBack}>
          ← {client.name}
        </button>
        <span>/</span>
        <b>{draft.title}</b>
        <span className={`draft-status status-${draft.status}`}>
          <i />
          {draft.status === 'in_review' ? 'In Review' : draft.status}
        </span>
        {!hasReview && <span className="not-reviewed-pill">Not reviewed yet</span>}
      </div>

      <div className="title-row" style={{ marginBottom: 16 }}>
        <div>
          <h1>{draft.title}</h1>
          <p className="sub">
            v{draft.current_version} · {client.name} ({client.brand_voice})
          </p>
        </div>
        <div className="draft-header-actions">
          <SaveIndicator status={saveStatus} lastSavedAt={lastSavedAt} />
          <span className="score-chip">
            Brand score <b>{hasReview && displayScore !== null ? displayScore : '—'}</b>
          </span>
          <button className="textbtn" onClick={() => setHistoryOpen(true)}>
            <Clock3 size={14} /> History ({versions.length})
          </button>
          <button className="primary" onClick={() => void runReview()} disabled={!content.trim()}>
            <Sparkles size={14} /> Review draft
          </button>
        </div>
      </div>

      {viewingVersion && (
        <div className="readonly-banner">
          <Eye size={15} />
          <span>
            Viewing <b>v{viewingVersion.version_number}</b> (read-only) ·{' '}
            {new Date(viewingVersion.created_at).toLocaleString()}
          </span>
          <div className="readonly-actions">
            <button
              className="textbtn"
              onClick={() => void handleRestoreVersion(viewingVersion.version_number)}
            >
              <RotateCcw size={13} /> Restore this version
            </button>
            <button className="quiet" onClick={() => setViewingVersion(null)}>
              Back to latest
            </button>
          </div>
        </div>
      )}

      <div className="workspace">
        <section className="editor">
          <div className="panehead">
            <b>{viewingVersion ? `Version ${viewingVersion.version_number}` : 'Draft editor'}</b>
            <span>
              {content.length} chars
              {client.max_length && (
                <span className={overLimit ? 'limit-red' : ''}>
                  {' '}
                  · {content.length}/{client.max_length} max
                </span>
              )}
            </span>
          </div>
          <textarea
            className="draft-input"
            value={viewingVersion ? viewingVersion.content : content}
            readOnly={Boolean(viewingVersion)}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write or paste your draft here…"
          />
        </section>

        <section className="suggestions">
          <div className="panehead">
            <b>Suggestions</b>
            <span className="tinycount">{review ? review.suggestions.length : 0}</span>
          </div>
          {!review ? (
            <div className="empty">
              <Sparkles size={20} />
              <b>Not reviewed yet</b>
              <span>Run a brand voice review to see suggestions and your score.</span>
            </div>
          ) : review.suggestions.length === 0 ? (
            <div className="empty">
              <Check size={20} />
              <b>Looks on-brand</b>
              <span>No issues found in this draft.</span>
            </div>
          ) : (
            review.suggestions.map((s) => (
              <article key={s.id} className={`suggestion ${s.status}`}>
                <div className="suggesthead">
                  <span className={s.source === 'ai' ? 'ai tag' : 'code tag'}>
                    {s.source === 'ai' ? 'AI check' : 'Code check'}
                  </span>
                  <span>{s.issue_type}</span>
                </div>
                <div className="original">“{s.original_text}”</div>
                <p className="explanation">{s.explanation}</p>
                {s.status === 'pending' ? (
                  <div className="actions">
                    <button className="accept" onClick={() => applySuggestion(s, 'accepted')}>
                      <Check size={13} /> Accept ({s.suggested_fix})
                    </button>
                    <button onClick={() => applySuggestion(s, 'dismissed')}>
                      <X size={13} /> Dismiss
                    </button>
                  </div>
                ) : (
                  <div className="resolvedline">
                    <span className={`statuschip ${s.status}`}>{s.status}</span>
                  </div>
                )}
              </article>
            ))
          )}
        </section>
      </div>

      {historyOpen && (
        <div className="drawer">
          <button className="close" onClick={() => setHistoryOpen(false)} aria-label="Close history">
            <X />
          </button>
          <div className="eyebrow">VERSION HISTORY</div>
          <h2>{draft.title}</h2>
          <VersionList
            versions={versions}
            currentVersion={draft.current_version}
            selectedVersion={viewingVersion?.version_number ?? null}
            onSelectVersion={(v) => {
              setViewingVersion(v.version_number === draft.current_version ? null : v);
              setHistoryOpen(false);
            }}
            onCompareWithCurrent={(fromVer) => {
              setCompareFrom(fromVer);
              void compareVersions(fromVer, draft.current_version);
            }}
            onRestoreVersion={(ver) => void handleRestoreVersion(ver)}
          />
          {diff && compareFrom !== null && (
            <VersionDiff
              fromLabel={`v${compareFrom}`}
              toLabel={`v${draft.current_version} (current)`}
              parts={diff}
            />
          )}
        </div>
      )}
    </section>
  );
}
