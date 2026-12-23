import type { WorkspaceStats } from '../services/api';

interface InsightsPanelProps {
  stats: WorkspaceStats | null;
  loading?: boolean;
}

export function InsightsPanel({ stats, loading }: InsightsPanelProps) {
  if (loading || !stats) {
    return <div className="empty-state">Loading workspace insights…</div>;
  }

  return (
    <div className="insights-panel">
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
