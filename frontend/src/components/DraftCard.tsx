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
  const overLimit = Boolean(maxLength && draft.char_count > maxLength);
  const notReviewed = draft.score === null;

  return (
    <article className={`draft-card ${draft.status === 'archived' ? 'is-archived' : ''}`}>
      <div className="draft-card-head">
        <span className={`draft-status status-${draft.status}`}>
          <i />
          {STATUS_LABEL[draft.status]}
        </span>
        <span className="draft-version">v{draft.current_version}</span>
      </div>

      <h3 className="draft-card-title" onClick={() => onOpen(draft)}>
        {draft.title}
      </h3>
      <p className="draft-card-excerpt">{draft.content || 'Empty draft…'}</p>

      {overLimit && (
        <div className="draft-limit-warn">
          <AlertTriangle size={12} />
          <span>
            {draft.char_count}/{maxLength} chars (exceeds limit)
          </span>
        </div>
      )}

      <div className="draft-card-meta">
        <span>
          {notReviewed ? (
            <span className="not-reviewed-pill">Not reviewed yet · —</span>
          ) : (
            <>
              Score <b>{draft.score}</b>
            </>
          )}
        </span>
        <span>{draft.word_count} words</span>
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
