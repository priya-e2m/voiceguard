import { useState } from 'react';
import { Upload } from 'lucide-react';
import type { Client, Draft, Rule } from '../services/api';
import { useDrafts } from '../hooks/useDrafts';
import { useActivity } from '../hooks/useActivity';
import { DraftsTable } from './DraftsTable';
import { ActivityTimeline } from './ActivityTimeline';
import { InsightsPanel } from './InsightsPanel';

export type WorkspaceTab = 'drafts' | 'activity' | 'guide' | 'rules' | 'insights';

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
  const [tab, setTab] = useState<WorkspaceTab>('drafts');
  const [newTitle, setNewTitle] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);

  const { drafts, loading: draftsLoading, createDraft, archiveDraft, unarchiveDraft } = useDrafts(client.id);
  const { events, stats, loading: activityLoading } = useActivity(client.id);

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
            ['drafts', 'Drafts'],
            ['activity', 'Activity'],
            ['guide', 'Brand guide'],
            ['rules', 'Rules'],
            ['insights', 'Insights'],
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
          onSelectDraft={(draftId) => {
            const found = drafts.find((d) => d.id === draftId);
            if (found) onOpenDraft(found);
          }}
        />
      )}

      {tab === 'guide' && (
        <div className="guidebox" style={{ padding: 20 }}>
          <div className="title-row" style={{ marginBottom: 16 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>Brand guide</h2>
              <p className="sub">Upload a new guide (.md, .txt, .pdf) to extract rules.</p>
            </div>
            <label className="primary upload">
              <Upload size={15} /> Upload guide
              <input
                type="file"
                accept=".md,.txt,.pdf"
                onChange={() => onNotify('Guide uploaded · extracting rules…')}
              />
            </label>
          </div>
          <p className="sub">
            {client.chunks_count} indexed sections · {client.rules_count} active rules.
          </p>
        </div>
      )}

      {tab === 'rules' && (
        <div className="guidebox">
          <div className="panehead">
            <b>Extracted rules</b>
            <span>{rules.length} rules</span>
          </div>
          {rules.map((r) => (
            <div key={r.id} className="ruleline">
              <b>{r.rule_type}</b>
              <span>{r.pattern}</span>
              <span>→ {r.replacement || '—'}</span>
              <blockquote>{r.original_quote}</blockquote>
            </div>
          ))}
        </div>
      )}

      {tab === 'insights' && <InsightsPanel stats={stats} loading={activityLoading} />}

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
              Create draft
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
