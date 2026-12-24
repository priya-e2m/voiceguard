import { Roll } from '../public/Common';
import { useEffect, useState } from 'react';
import {useRevision} from '../services/live';
import { Check, Clock3, Eye, RotateCcw, Sparkles, X } from 'lucide-react';
import { api, RateLimitError, type Client, type Draft, type DraftVersion, type Review, type RewriteResult, type Suggestion } from '../services/api';
import { useDraftVersions } from '../hooks/useDraftVersions';
import { useAutosave } from '../hooks/useAutosave';
import { brandScore } from '../lib/score';
import { SaveIndicator } from './SaveIndicator';
import { VersionList } from './VersionList';
import { VersionDiff } from './VersionDiff';
import { EditorSkeleton } from './loading/Skeletons';
import { useSkeletonLoading } from './loading/useSkeletonLoading';
import { BrandAssistantDrawer } from './BrandAssistant';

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
  const [draftLoading,setDraftLoading]=useState(true);
  const [draftLoadError,setDraftLoadError]=useState('');
  const [draftLoadRetry,setDraftLoadRetry]=useState(0);
  const {showSkeleton:showEditorSkeleton,timedOut:draftTimedOut}=useSkeletonLoading(draftLoading);
  const [content, setContent] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [viewingVersion, setViewingVersion] = useState<DraftVersion | null>(null);
  const [compareFrom, setCompareFrom] = useState<number | null>(null);
  const [rateLimitSec, setRateLimitSec] = useState(0);
  const [rewriteResult, setRewriteResult] = useState<RewriteResult | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState('');
  const [selectedText, setSelectedText] = useState('');
  const revision=useRevision();

  useEffect(() => {
    if (rateLimitSec <= 0) return;
    const t = setTimeout(() => setRateLimitSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [rateLimitSec]);

  const { versions, diff, setDiff, reload: reloadVersions, compareVersions, restoreVersion } =
    useDraftVersions(client.id, draftId);

  useEffect(() => {
    let active = true;
    setDraft(null);
    setContent('');
    setReview(null);
    setDraftLoading(true);
    setDraftLoadError('');
    api
      .draft(client.id, draftId)
      .then((d) => {
        if (!active) return;
        setDraft(d);
        setContent(d.content ?? (d as unknown as { current_text?: string }).current_text ?? '');
        void api.reviews(client.id).then(rows=>{if(active)setReview(rows.find(r=>r.draft_id===draftId)||null)}).catch(()=>{});
        setViewingVersion(null);
      })
      .catch((error) => {if(active)setDraftLoadError(error instanceof Error?error.message:'Could not load draft')})
      .finally(()=>{if(active)setDraftLoading(false)});
    return () => {
      active = false;
    };
  }, [client.id, draftId,draftLoadRetry]);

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

  useEffect(()=>{
    if(!draft || isDirty || content!==draft.content)return;
    let live=true;
    void Promise.all([api.draft(client.id,draftId),api.reviews(client.id)]).then(([d,rows])=>{
      if(!live)return;
      setDraft(d);setContent(d.content);setReview(rows.find(r=>r.draft_id===draftId)||null);
    }).catch(()=>{});
    return()=>{live=false;};
  },[revision]);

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
    try {
      const r = await api.reviewDraft(client.id, draft.id);
      const score = brandScore(r.suggestions);
      const updated = await api.updateDraft(client.id, draft.id, {
        status: 'in_review',
        score,
        note: 'Ran brand voice review',
      });
      setDraft(updated);
      setReview(r);
      onNotify('Brand voice review complete');
    } catch (error) {
      if (error instanceof RateLimitError) {
        setRateLimitSec(error.retryAfter);
        onNotify(`Too many requests, try again in ${error.retryAfter} seconds`);
      } else {
        onNotify(error instanceof Error ? error.message : 'Review failed');
      }
    }
  }

  async function runRewrite() {
    if (!draft) return;
    await flush();
    setRewriting(true);
    try {
      const currentReview=review || await api.reviewDraft(client.id,draft.id);
      setReview(currentReview);
      const res = await api.rewrite(currentReview.id, content, client.id);
      setRewriteResult(res);
      onNotify(`Rewrite ready · Score ${res.verification.score}`);
    } catch (error) {
      if (error instanceof RateLimitError) {
        setRateLimitSec(error.retryAfter);
        onNotify(`Too many requests, try again in ${error.retryAfter} seconds`);
      } else {
        onNotify('Rewrite failed');
      }
    } finally {
      setRewriting(false);
    }
  }

  async function applyRewrite() {
    if (!draft || !rewriteResult) return;
    const nextText = rewriteResult.rewritten_text;
    setContent(nextText);
    const updated = await api.updateDraft(client.id, draft.id, {
      content: nextText,
      note: 'Applied verified brand voice rewrite',
      score: rewriteResult.verification.score,
    });
    setDraft(updated);
    setRewriteResult(null);
    await reloadVersions();
    onNotify('Rewrite applied');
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
    void api.updateSuggestion(s.id,action).catch(()=>onNotify('Could not save suggestion'));
    if(action==='accepted' && draft) void api.updateDraft(client.id,draft.id,{content:nextContent,note:'Accepted suggestion',change_type:'accepted_suggestion'} as Parameters<typeof api.updateDraft>[2]).then(setDraft).catch(()=>onNotify('Could not save edit'));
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
        {showEditorSkeleton?<EditorSkeleton/>:draftTimedOut||draftLoadError?<div className="empty-state" role="alert"><b>Could not load draft</b><span>{draftLoadError||'The request took too long. Please try again.'}</span><button className="textbtn" onClick={()=>setDraftLoadRetry(v=>v+1)}>Retry</button><button className="textbtn" onClick={()=>void navigator.clipboard?.writeText(draftLoadError||'Draft request timed out')}>Copy details</button></div>:null}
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
          {review?.cached && <span className="statuschip">Instant result</span>}
          <button className="textbtn" onClick={() => setHistoryOpen(true)}>
            <Clock3 size={14} /> History ({versions.length})
          </button>
          <button className="textbtn" onClick={() => {
            setAssistantPrompt(selectedText.trim()
              ? `Rewrite the selected text in ${client.name}'s brand voice:\n\n${selectedText.trim()}`
              : 'Help me write or refine this draft in the client brand voice.');
            setAssistantOpen(true);
          }}><Sparkles size={14} /> Ask assistant</button>
          <button className="primary" onClick={() => void runReview()} disabled={!(content || '').trim() || rateLimitSec > 0}>
            <Roll><Sparkles size={14} /> Review draft</Roll>
          </button>
          {review&&<button className="quiet" onClick={()=>void (async()=>{
            try{
              await flush();
              const r=await api.finalize(review.id,content);
              await api.updateDraft(client.id,draft.id,{status:'finalized'});
              setReview(r);onNotify('Draft finalized');
            }catch{onNotify('Could not finalize draft');}
          })()}>Finalize</button>}
          <button
            className="primary rewrite-action"
            onClick={() => void runRewrite()}
            disabled={!(content || '').trim() || rewriting || rateLimitSec > 0}
          >
            <Roll><Sparkles size={14} /> {rewriting ? 'Rewriting…' : 'Rewrite in brand voice'}</Roll>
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

      {rewriteResult && (
        <div className="rewrite-result">
          <div>
            <b>Verified Rewrite · Score {rewriteResult.verification.score}</b>
            <span>Attempts: {rewriteResult.verification.attempts}</span>
            <button className="primary" onClick={() => void applyRewrite()}>
              <Roll><Check size={13} /> Apply rewrite</Roll>
            </button>
            <button className="quiet" onClick={() => setRewriteResult(null)}>
              Dismiss
            </button>
          </div>
          <p>{rewriteResult.rewritten_text}</p>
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
            onSelect={(e) => {
              const input = e.currentTarget;
              setSelectedText(input.value.slice(input.selectionStart, input.selectionEnd));
            }}
            placeholder="Write or paste your draft here…"
          />
        </section>

        <section className="suggestions">
          <div className="panehead sticky-head">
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
                  <span>
                    <i className={`severity ${s.severity || 'medium'}`} />
                    {s.issue_type}
                  </span>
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

      {assistantOpen && <BrandAssistantDrawer
        client={client}
        draftId={draft.id}
        initialPrompt={assistantPrompt}
        onNotify={onNotify}
        onClose={() => setAssistantOpen(false)}
        onDraftApplied={(nextContent, nextDraft) => {
          setContent(nextContent);
          setDraft(nextDraft);
          setAssistantOpen(false);
          onNotify('Assistant answer added to this draft');
        }}
      />}
    </section>
  );
}


