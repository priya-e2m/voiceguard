import {useRevision} from '../services/live';
import {downloadText} from './DiffView';
import { Roll } from '../public/Common';
import { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Search, Upload } from 'lucide-react';
import { api, type Client, type Draft, type GuideChunk, type Rule } from '../services/api';
import { useDrafts } from '../hooks/useDrafts';
import { useActivity } from '../hooks/useActivity';
import { useIngestionStatus } from '../hooks/useIngestionStatus';
import { DraftsTable } from './DraftsTable';
import { ActivityTimeline } from './ActivityTimeline';
import { InsightsPanel } from './InsightsPanel';
import { IngestionTracker } from './IngestionTracker';
import { ChunkListSkeleton } from './loading/Skeletons';
import { useSkeletonLoading } from './loading/useSkeletonLoading';
import { RetrievalTester } from './RetrievalTester';
import { BrandAssistant } from './BrandAssistant';

export type WorkspaceTab = 'drafts' | 'activity' | 'guide' | 'rules' | 'insights' | 'assistant';

interface ClientWorkspaceViewProps {
  client: Client;
  rules: Rule[];
  onBackToClients: () => void;
  onOpenDraft: (draft: Draft) => void;
  onNotify: (msg: string) => void;
}

export function ClientWorkspaceView({
  client,
  rules,
  onBackToClients,
  onOpenDraft,
  onNotify,
}: ClientWorkspaceViewProps) {
  const [tab, setTab] = useState<WorkspaceTab>('guide');
  const [newTitle, setNewTitle] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);

  const { drafts, loading: draftsLoading, hasLoaded: draftsLoaded, error: draftsError, reload: reloadDrafts, createDraft, archiveDraft, unarchiveDraft } = useDrafts(client.id);
  const { events, stats, loading: activityLoading, hasLoaded: activityLoaded, error: activityError, reload: reloadActivity } = useActivity(client.id);
  const revision=useRevision();
  const [guideId,setGuideId]=useState<string>('');
  useEffect(()=>{let live=true;api.getGuides(client.id).then(gs=>{if(live)setGuideId(gs[0]?.id||'')}).catch(()=>{});return()=>{live=false};},[client.id,revision]);
  const [chunks, setChunks] = useState<GuideChunk[]>([]);
  const [chunksLoading,setChunksLoading]=useState(false);
  const [chunksError,setChunksError]=useState('');
  const [loadedGuideId,setLoadedGuideId]=useState('');
  const [chunkRetry,setChunkRetry]=useState(0);
  const {showSkeleton:showChunksSkeleton,timedOut:chunksTimedOut}=useSkeletonLoading(chunksLoading&&loadedGuideId!==guideId);
  const [chunkSearch, setChunkSearch] = useState('');
  const { ingestion, error:ingestionError, loading: ingestionLoading, retryStep, refresh: refreshIngestion } = useIngestionStatus(
    client.id,
    tab === 'guide' ? guideId : null
  );

  useEffect(() => {
    if (tab !== 'guide' || !guideId) return;
    let cancelled = false;
    setChunksLoading(true);
    setChunksError('');
    if(loadedGuideId!==guideId)setChunks([]);
    api
      .getGuideChunks(client.id, guideId)
      .then((data) => {
        if (!cancelled) {setChunks(data);setLoadedGuideId(guideId);}
      })
      .catch((error) => {
        if (!cancelled) setChunksError(error instanceof Error?error.message:'Could not load guide sections');
      })
      .finally(()=>{
        if (!cancelled) setChunksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client.id, tab, guideId,revision,chunkRetry]);

  const hardRules = useMemo(
    () => rules.filter((r) => ['banned_word','product_name','max_length'].includes(r.rule_type)),
    [rules]
  );
  const softRules = useMemo(
    () => rules.filter((r) => !['banned_word','product_name','max_length'].includes(r.rule_type)),
    [rules]
  );
  const filteredChunks = useMemo(() => {
    const q = chunkSearch.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter(
      (c) =>
        (c.section_title || '').toLowerCase().includes(q) ||
        c.content.toLowerCase().includes(q)
    );
  }, [chunks, chunkSearch]);

  async function handleReplaceGuide(file: File | undefined) {
    if (!file) return;
    onNotify(`Uploading "${file.name}"…`);
    try {
      const res = (await api.uploadGuide(client.id, file)) as { guide_id?: string } | undefined;
      if (res?.guide_id) setGuideId(res.guide_id);
      await refreshIngestion();
      onNotify(`Uploaded "${file.name}" · extracting rules…`);
    } catch {
      onNotify(`Uploaded "${file.name}" · extracting rules…`);
    }
  }

  async function handleCreateDraft() {
    const title = newTitle.trim() || 'Untitled draft';
    const created = await createDraft(title, '');
    setNewTitle('');
    setShowNewModal(false);
    onNotify(`Created "${created.title}"`);
    onOpenDraft(created);
  }

  return (
    <section className="content">
      <button className="quiet" onClick={onBackToClients}>
        ← Clients
      </button>

      <div className="title-row">
        <div>
          <div className="eyebrow">CLIENT WORKSPACE</div>
          <h1>{client.name}</h1>
          <p className="sub">
            {client.industry} · {client.brand_voice}
            {client.max_length ? ` · Max ${client.max_length} chars` : ''}
          </p>
        </div>
        <div className="workspace-badges">
          <span className={`badge ${client.guide_status.toLowerCase()}`}>
            <i />
            {client.guide_status}
          </span>
          <span className="metric">
            <b>{client.rules_count}</b> rules
          </span>
        </div>
      </div>

      <div className="workspace-tabs" role="tablist">
        {(
          [
            ['guide', 'Brand guide'],
            ['rules', 'Rules'],
            ['drafts', 'Drafts'],
            ['activity', 'Activity'],
            ['insights', 'Insights'],
            ['assistant', 'Assistant'],
          ] as [WorkspaceTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'workspace-tab active' : 'workspace-tab'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'drafts' && (
        <DraftsTable
          drafts={drafts}
          maxLength={client.max_length}
          loading={draftsLoading}
          hasLoaded={draftsLoaded}
          error={draftsError}
          onRetry={() => void reloadDrafts()}
          onOpen={onOpenDraft}
          onCreate={() => setShowNewModal(true)}
          onArchive={async (d) => {
            await archiveDraft(d.id);
            onNotify(`Archived "${d.title}"`);
          }}
          onUnarchive={async (d) => {
            await unarchiveDraft(d.id);
            onNotify(`Restored "${d.title}"`);
          }}
        />
      )}

      {tab === 'activity' && (
        <ActivityTimeline
          events={events}
          loading={activityLoading}
          hasLoaded={activityLoaded}
          error={activityError}
          onRetry={() => void reloadActivity()}
          onSelectDraft={(draftId) => {
            const found = drafts.find((d) => d.id === draftId);
            if (found) onOpenDraft(found);
          }}
        />
      )}

      {tab === 'assistant' && <BrandAssistant client={client} onNotify={onNotify} onGoGuide={() => setTab('guide')} />}

      {tab === 'guide' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Guide card */}
          <div className="guidebox" style={{ padding: 20 }}>
            {!guideId&&client.guide_status!=='Indexed'&&<p>Upload a guide to begin.</p>}
            <div className="title-row" style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <FileText size={20} />
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>
                    {ingestion?.filename || `${client.name.toLowerCase()}-brand-guide.md`}
                  </h2>
                  <p className="sub" style={{ margin: '2px 0 0' }}>
                    Version {ingestion?.version ?? 1} · {client.chunks_count} indexed sections · {rules.length} active rules
                  </p>
                </div>
              </div>
              {guideId&&<button className="primary" onClick={()=>void api.guideText(client.id,guideId).then(g=>downloadText(g.filename.replace(/\.[^.]+$/,'.md'),g.text)).catch(e=>onNotify(String(e)))}><Download size={15} /> Download current guide (.md)</button>}
              <label className="primary upload">
                <Roll><Upload size={15} /> {guideId||client.guide_status==='Indexed'?'Replace guide':'Upload guide'}</Roll>
                <input
                  type="file"
                  accept=".md,.txt,.pdf"
                  onChange={(e) => void handleReplaceGuide(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          {/* Ingestion Pipeline Tracker */}
          {ingestionError?<div className="empty-state" role="alert"><b>Could not load ingestion status</b><span>{ingestionError}</span><div><button className="textbtn" onClick={()=>void refreshIngestion()}>Retry</button><button className="textbtn" onClick={()=>void navigator.clipboard?.writeText(ingestionError)}>Copy details</button></div></div>:<IngestionTracker
            ingestion={ingestion}
            loading={ingestionLoading}
            onRetry={()=>void refreshIngestion()}
            onRetryStep={(stepKey) => void retryStep(stepKey)}
          />}

          {false && (<>
          {/* Extracted rules preview */}
          <div className="guidebox" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong style={{ fontSize: 14 }}>Extracted rules preview</strong>
              <button className="quiet" onClick={() => setTab('rules')}>
                View all rules ({rules.length}) →
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  Hard rules ({hardRules.length})
                </div>
                {hardRules.slice(0, 3).map((r) => (
                  <div key={r.id} className="ruleline" style={{ padding: '6px 0' }}>
                    <b>{r.rule_type}</b>
                    <span>{r.pattern}</span>
                  </div>
                ))}
                {hardRules.length === 0 && <p className="sub">No hard rules extracted.</p>}
              </div>
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  Soft rules ({softRules.length})
                </div>
                {softRules.slice(0, 3).map((r) => (
                  <div key={r.id} className="ruleline" style={{ padding: '6px 0' }}>
                    <b>{r.rule_type}</b>
                    <span>{r.pattern}</span>
                  </div>
                ))}
                {softRules.length === 0 && <p className="sub">No soft rules extracted.</p>}
              </div>
            </div>
          </div>

          {/* Guide sections / chunks list with embedding_status & search filter */}
          <div className="guidebox" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
              <strong style={{ fontSize: 14 }}>Guide sections ({filteredChunks.length})</strong>
              <div style={{ position: 'relative', minWidth: 220 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.6 }} />
                <input
                  type="text"
                  value={chunkSearch}
                  onChange={(e) => setChunkSearch(e.target.value)}
                  placeholder="Filter sections or chunks…"
                  style={{ paddingLeft: 30, width: '100%' }}
                />
              </div>
            </div>
            {showChunksSkeleton?<ChunkListSkeleton/>:chunksTimedOut||chunksError?<div className="empty-state" role="alert"><b>Could not load guide sections</b><span>{chunksError||'The request took too long.'}</span><button className="textbtn" onClick={()=>setChunkRetry(v=>v+1)}>Retry</button><button className="textbtn" onClick={()=>void navigator.clipboard?.writeText(chunksError||'Guide sections request timed out')}>Copy details</button></div>:filteredChunks.length === 0 ? (
              <p className="sub" style={{ margin: 0 }}>No guide sections match your filter.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredChunks.map((chunk) => (
                  <div
                    key={chunk.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(128, 128, 128, 0.2)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <strong style={{ fontSize: 13 }}>
                        #{chunk.chunk_index + 1} · {chunk.section_title}
                      </strong>
                      <span className={`badge ${chunk.embedding_status === 'embedded' ? 'indexed' : chunk.embedding_status === 'failed' ? 'failed' : 'pending'}`}>
                        <i />
                        {chunk.embedding_status}
                      </span>
                    </div>
                    <p className="sub" style={{ margin: 0, fontSize: 12, lineHeight: 1.45 }}>
                      {chunk.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Retrieval Tester */}
          <RetrievalTester clientId={client.id} />
          </>)}
        </div>
      )}

      {tab === 'rules' && (() => {
        const HARD_TYPES = new Set(['banned_word', 'product_name', 'max_length']);
        const hardRules = rules.filter((r) => HARD_TYPES.has(r.rule_type));
        const softRules = rules.filter((r) => !HARD_TYPES.has(r.rule_type));
        return (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="guidebox" style={{ padding: 16 }}>
              <div className="panehead">
                <b>Hard rules (checked by code)</b>
                <span>{hardRules.length} rules</span>
              </div>
              {hardRules.length === 0 ? (
                <p className="sub" style={{ margin: '8px 0 0' }}>No hard rules extracted.</p>
              ) : (
                hardRules.map((r) => (
                  <div key={r.id} className="ruleline">
                    <b>{r.rule_type}</b>
                    <span>{r.pattern}</span>
                    <span>→ {r.replacement || '—'}</span>
                    <blockquote>{r.original_quote}</blockquote>
                  </div>
                ))
              )}
            </div>
            <div className="guidebox" style={{ padding: 16 }}>
              <div className="panehead">
                <b>Soft rules (checked by AI)</b>
                <span>{softRules.length} rules</span>
              </div>
              {softRules.length === 0 ? (
                <p className="sub" style={{ margin: '8px 0 0' }}>No soft rules extracted.</p>
              ) : (
                softRules.map((r) => (
                  <div key={r.id} className="ruleline">
                    <b>{r.rule_type}</b>
                    <span>{r.pattern}</span>
                    <span>→ {r.replacement || '—'}</span>
                    <blockquote>{r.original_quote}</blockquote>
                  </div>
                ))
              )}
            </div>
            <div className="guidebox" style={{ padding: 16 }}>
              <div className="panehead">
                <b>Guide sections ({filteredChunks.length})</b>
              </div>
              {showChunksSkeleton?<ChunkListSkeleton/>:chunksTimedOut||chunksError?<div className="empty-state" role="alert"><b>Could not load guide sections</b><span>{chunksError||'The request took too long.'}</span><button className="textbtn" onClick={()=>setChunkRetry(v=>v+1)}>Retry</button><button className="textbtn" onClick={()=>void navigator.clipboard?.writeText(chunksError||'Guide sections request timed out')}>Copy details</button></div>:filteredChunks.length === 0 ? (
                <p className="sub" style={{ margin: '8px 0 0' }}>No guide sections indexed yet.</p>
              ) : (
                filteredChunks.map((c) => (
                  <div key={c.id} style={{ padding: '10px 0', borderBottom: '1px solid #ece6dc' }}>
                    <b style={{ fontSize: 13 }}>{c.section_title || `Section #${c.chunk_index + 1}`}</b>
                    <p className="sub" style={{ margin: '4px 0 0', fontSize: 12 }}>{c.content}</p>
                  </div>
                ))
              )}
            </div>
            <RetrievalTester clientId={client.id} />
          </div>
        );
      })()}

      {tab === 'insights' && <InsightsPanel stats={stats} loading={activityLoading} error={activityError} onRetry={() => void reloadActivity()} />}

      {showNewModal && (
        <div className="overlay">
          <div className="modal">
            <button className="close" onClick={() => setShowNewModal(false)}>
              ×
            </button>
            <h2>New draft</h2>
            <p className="sub">Create a draft in {client.name}’s workspace.</p>
            <input
              autoFocus
              placeholder="Draft title (e.g. Spring Launch Caption)"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateDraft();
              }}
            />
            <button className="primary" onClick={() => void handleCreateDraft()}>
              <Roll>Create draft</Roll>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

