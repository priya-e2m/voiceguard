import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, ArrowUpRight, AlertTriangle, LayoutGrid, List, Plus, Search } from 'lucide-react';
import type { Draft, DraftStatus } from '../services/api';
import { DraftCard } from './DraftCard';
import { DraftsGridSkeleton } from './loading/DraftsGridSkeleton';
import { DraftsTableSkeleton } from './loading/Skeletons';
import { useSkeletonLoading } from './loading/useSkeletonLoading';

interface DraftsTableProps {
  drafts: Draft[];
  maxLength?: number;
  loading?: boolean;
  hasLoaded?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpen: (draft: Draft) => void;
  onCreate: () => void;
  onArchive: (draft: Draft) => void;
  onUnarchive: (draft: Draft) => void;
}

const STATUS_TABS: { key: 'all' | DraftStatus; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'in_review', label: 'In Review' },
  { key: 'finalized', label: 'Finalized' },
  { key: 'archived', label: 'Archived' },
];

export function DraftsTable({
  drafts,
  maxLength,
  loading,
  hasLoaded = false,
  error,
  onRetry,
  onOpen,
  onCreate,
  onArchive,
  onUnarchive,
}: DraftsTableProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | DraftStatus>('all');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const { showSkeleton, timedOut } = useSkeletonLoading(Boolean(loading && !hasLoaded));

  const filtered = useMemo(() => {
    return drafts.filter((d) => {
      if (statusFilter === 'all' && d.status === 'archived') return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q);
    });
  }, [drafts, statusFilter, query]);

  return (
    <div className="drafts-section">
      <div className="drafts-toolbar">
        <div className="status-pills">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              className={statusFilter === t.key ? 'pill active' : 'pill'}
              onClick={() => setStatusFilter(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="drafts-toolbar-right">
          <label className="search-input">
            <Search size={13} />
            <input
              placeholder="Search drafts…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            className="iconbtn"
            aria-label="Toggle grid or list view"
            onClick={() => setViewMode((v) => (v === 'list' ? 'grid' : 'list'))}
          >
            {viewMode === 'list' ? <LayoutGrid size={15} /> : <List size={15} />}
          </button>
          <button className="primary" onClick={onCreate}>
            <Plus size={14} /> New draft
          </button>
        </div>
      </div>

      {showSkeleton ? (
        viewMode === 'grid' ? <DraftsGridSkeleton /> : <DraftsTableSkeleton />
      ) : (timedOut && !hasLoaded) || (error && !hasLoaded) ? (
        <div className="empty-state" role="alert">
          <b>{timedOut && !error ? 'Draft loading timed out' : 'Could not load drafts'}</b>
          <span>{error || 'The request took too long. Please try again.'}</span>
          <div>
            <button className="textbtn" onClick={() => onRetry?.()}>Retry</button>
            <button className="textbtn" onClick={() => void navigator.clipboard?.writeText(error || 'Draft loading timed out')}>Copy details</button>
          </div>
        </div>
      ) : loading && !hasLoaded ? null : (
      filtered.length === 0 ? (
        <div className="empty-state">
          <b>No drafts match this filter</b>
          <span>Create a new draft or switch status filters.</span>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="drafts-grid">
          {filtered.map((d) => (
            <DraftCard
              key={d.id}
              draft={d}
              maxLength={maxLength}
              onOpen={onOpen}
              onArchive={onArchive}
              onUnarchive={onUnarchive}
            />
          ))}
        </div>
      ) : (
        <div className="drafts-table-wrap">
          <table className="drafts-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Status</th>
                <th>Version</th>
                <th>Score</th>
                <th>Length</th>
                <th>Updated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => {
                const charCount = (d.current_text ?? d.content ?? '').length;
                const versionNum = d.version_count ?? d.current_version ?? 1;
                const overLimit = Boolean(maxLength && charCount > maxLength);
                const score = d.score;
                const notReviewed = score === null || score === undefined;
                const scoreColor =
                  notReviewed
                    ? undefined
                    : score >= 85
                      ? { background: '#dcfce7', color: '#166534' }
                      : score >= 60
                        ? { background: '#fef3c7', color: '#92400e' }
                        : { background: '#fee2e2', color: '#991b1b' };
                return (
                  <tr key={d.id} className={d.status === 'archived' ? 'is-archived' : ''}>
                    <td>
                      <button className="draft-title-btn" onClick={() => onOpen(d)}>
                        {d.title}
                      </button>
                    </td>
                    <td>
                      <span className={`draft-status status-${d.status}`}>
                        <i />
                        {d.status === 'in_review'
                          ? 'In Review'
                          : d.status.charAt(0).toUpperCase() + d.status.slice(1)}
                      </span>
                    </td>
                    <td>v{versionNum}</td>
                    <td>
                      {notReviewed ? (
                        <span className="not-reviewed-pill">Not reviewed yet</span>
                      ) : (
                        <span
                          className="score-chip"
                          style={{
                            ...scoreColor,
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontWeight: 600,
                            fontSize: 12,
                          }}
                        >
                          {score}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={overLimit ? 'limit-red' : ''}>
                        {charCount}
                        {maxLength ? `/${maxLength}` : ''} chars
                        {overLimit && <AlertTriangle size={12} style={{ marginLeft: 4, verticalAlign: 'middle' }} />}
                      </span>
                    </td>
                    <td>{new Date(d.updated_at).toLocaleDateString()}</td>
                    <td className="row-actions">
                      <button className="textbtn" onClick={() => onOpen(d)}>
                        Open <ArrowUpRight size={13} />
                      </button>
                      {d.status === 'archived' ? (
                        <button className="quiet" onClick={() => onUnarchive(d)}>
                          <ArchiveRestore size={13} />
                        </button>
                      ) : (
                        <button className="quiet" onClick={() => onArchive(d)}>
                          <Archive size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      {loading && drafts.length > 0 && <span className="sub" role="status">Updating drafts…</span>}
      {error && hasLoaded && <span className="sub" role="status">Could not refresh drafts. Showing saved results.</span>}
    </div>
  );
}
