import { Clock, Eye, GitCompare, RotateCcw } from 'lucide-react';
import type { DraftVersion } from '../services/api';

interface VersionListProps {
  versions: DraftVersion[];
  currentVersion: number;
  selectedVersion: number | null;
  onSelectVersion: (version: DraftVersion) => void;
  onCompareWithCurrent: (versionNumber: number) => void;
  onRestoreVersion: (versionNumber: number) => void;
}

export function VersionList({
  versions,
  currentVersion,
  selectedVersion,
  onSelectVersion,
  onCompareWithCurrent,
  onRestoreVersion,
}: VersionListProps) {
  if (!versions.length) {
    return <div className="empty-state">No saved versions yet.</div>;
  }

  return (
    <div className="version-list">
      {versions.map((v) => {
        const isLatest = v.version_number === currentVersion;
        const isSelected = selectedVersion === v.version_number;
        return (
          <article
            key={v.id}
            className={`version-item ${isSelected ? 'selected' : ''}`}
          >
            <div className="version-item-head">
              <b>
                v{v.version_number}
                {isLatest && <span className="demo">Current</span>}
              </b>
              <span className="version-score">
                {v.score === null ? '—' : `Score ${v.score}`}
              </span>
            </div>
            <p className="version-note">{v.note || 'Saved revision'}</p>
            <div className="version-meta">
              <Clock size={11} />
              <span>{v.author}</span>
              <span>·</span>
              <span>{new Date(v.created_at).toLocaleString()}</span>
            </div>
            <div className="version-actions">
              <button className="textbtn" onClick={() => onSelectVersion(v)}>
                <Eye size={12} /> {isLatest ? 'View' : 'Preview'}
              </button>
              {!isLatest && (
                <>
                  <button
                    className="quiet"
                    onClick={() => onCompareWithCurrent(v.version_number)}
                  >
                    <GitCompare size={12} /> Diff vs v{currentVersion}
                  </button>
                  <button
                    className="quiet"
                    onClick={() => onRestoreVersion(v.version_number)}
                  >
                    <RotateCcw size={12} /> Restore
                  </button>
                </>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
