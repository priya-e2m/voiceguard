import type { WorkspaceStats } from '../services/api';
import { InsightsSkeleton } from './loading/Skeletons';
import { useSkeletonLoading } from './loading/useSkeletonLoading';

interface InsightsPanelProps {
  stats: WorkspaceStats | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function InsightsPanel({ stats, loading, error, onRetry }: InsightsPanelProps) {
  const { showSkeleton, timedOut } = useSkeletonLoading(Boolean(loading && !stats));
  if (!stats) {
    if (showSkeleton) return <InsightsSkeleton />;
    if (error || timedOut) {
      const detail = error || 'The request took too long. Please try again.';
      return <div className="empty-state" role="alert"><b>{timedOut && !error ? 'Insights loading timed out' : 'Could not load insights'}</b><span>{detail}</span><div><button className="textbtn" onClick={onRetry}>Retry</button><button className="textbtn" onClick={() => void navigator.clipboard?.writeText(detail)}>Copy details</button></div></div>;
    }
    if (loading) return null;
    return <div className="empty-state">Insights are unavailable.</div>;
  }

  return (
    <div className="insights-panel" aria-busy={loading || undefined}>
      {loading && <span className="sub" role="status">Updating insights…</span>}
      <div className="insights-kpis">
        <div className="kpi-card">
          <span>Average Score</span>
          <b>{stats.average_score === null ? '—' : stats.average_score}</b>
        </div>
        <div className="kpi-card">
          <span>Total Drafts</span>
          <b>{stats.total_drafts}</b>
        </div>
        <div className="kpi-card">
          <span>Finalized</span>
          <b>{stats.finalized_drafts}</b>
        </div>
        <div className="kpi-card">
          <span>Total Reviews</span>
          <b>{stats.total_reviews}</b>
        </div>
      </div>

      <div className="insights-grid">
        <section className="insights-card">
          <h3>Score Trend</h3>
          <div className="trend-bars">
            {(stats.score_trend || []).map((pt) => (
              <div key={pt.date} className="trend-col">
                <div className="trend-bar-wrap">
                  <div
                    className="trend-bar"
                    style={{ height: `${Math.max(12, pt.score)}%` }}
                    title={`${pt.date}: ${pt.score}`}
                  />
                </div>
                <small>{pt.date}</small>
                <span>{pt.score}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="insights-card">
          <h3>Top Issue Types</h3>
          <div className="issue-bars">
            {(stats.top_issue_types || []).map((item) => (
              <div key={item.issue_type} className="issue-row">
                <span>{item.issue_type}</span>
                <div className="issue-track">
                  <div
                    className="issue-fill"
                    style={{ width: `${Math.min(100, item.count * 20)}%` }}
                  />
                </div>
                <b>{item.count}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
