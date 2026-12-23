import { Archive, ArchiveRestore, ArrowUpRight, AlertTriangle } from 'lucide-react';
import type { Draft } from '../services/api';

interface DraftCardProps {
  draft: Draft;
  maxLength?: number;
  onOpen: (draft: Draft) => void;
  onArchive: (draft: Draft) => void;
  onUnarchive: (draft: Draft) => void;
}

const STATUS_LABEL: Record<Draft['status'], string> = {
  draft: 'Draft',
  in_review: 'In Review',
  finalized: 'Finalized',
  archived: 'Archived',
};

export function DraftCard({ draft, maxLength, onOpen, onArchive, onUnarchive }: DraftCardProps) {
  const charCount = (draft.current_text ?? draft.content ?? '').length;
  const versionNum = draft.version_count ?? draft.current_version ?? 1;
  const overLimit = Boolean(maxLength && charCount > maxLength);
  const score = draft.score;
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
    <article className={`draft-card ${draft.status === 'archived' ? 'is-archived' : ''}`}>
      <div className="draft-card-head">
        <span className={`draft-status status-${draft.status}`}>
          <i />
          {STATUS_LABEL[draft.status]}
        </span>
        <span className="draft-version">v{versionNum}</span>
      </div>

      <h3 className="draft-card-title" onClick={() => onOpen(draft)}>
        {draft.title}
      </h3>
      <p className="draft-card-excerpt">{draft.current_text ?? draft.content ?? 'Empty draft…'}</p>

      {overLimit && (
        <div className="draft-limit-warn">
          <AlertTriangle size={12} />
          <span>
            {charCount}/{maxLength} chars (exceeds limit)
          </span>
        </div>
      )}

      <div className="draft-card-meta">
        <span>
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
        </span>
        <span>{charCount} chars</span>
        <span>{new Date(draft.updated_at).toLocaleDateString()}</span>
      </div>

      <div className="draft-card-actions">
        <button className="textbtn" onClick={() => onOpen(draft)}>
          Open <ArrowUpRight size={13} />
        </button>
        {draft.status === 'archived' ? (
          <button className="quiet" onClick={() => onUnarchive(draft)} title="Restore from archive">
            <ArchiveRestore size={13} /> Restore
          </button>
        ) : (
          <button className="quiet" onClick={() => onArchive(draft)} title="Archive draft">
            <Archive size={13} /> Archive
          </button>
        )}
      </div>
    </article>
  );
}
