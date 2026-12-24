import { useState } from 'react';
import { CheckCircle2, Circle, Loader2, RotateCcw, SkipForward, XCircle } from 'lucide-react';
import type { IngestionStatus, IngestionStep, IngestionStepKey, IngestionStepState } from '../services/api';
import { IngestionTrackerSkeleton } from './loading/Skeletons';
import { useSkeletonLoading } from './loading/useSkeletonLoading';

const STEP_LABELS: Record<IngestionStepKey, string> = {
  uploaded: 'Uploaded',
  text_extracted: 'Text extracted',
  chunked: 'Chunked',
  embedded: 'Embedded',
  vectors_stored: 'Vectors stored',
  rules_extracted: 'Rules extracted',
  ready: 'Ready',
};

const STEP_ORDER: IngestionStepKey[] = [
  'uploaded',
  'text_extracted',
  'chunked',
  'embedded',
  'vectors_stored',
  'rules_extracted',
  'ready',
];

interface IngestionTrackerProps {
  ingestion: IngestionStatus | null;
  loading?: boolean;
  onRetryStep?: (stepKey: IngestionStepKey) => void;
  onRetry?: () => void;
}

function StepIcon({ state }: { state: IngestionStepState }) {
  if (state === 'done') return <CheckCircle2 size={16} color="#16a34a" />;
  if (state === 'running') return <Loader2 size={16} color="#2563eb" className="spin" />;
  if (state === 'failed') return <XCircle size={16} color="#dc2626" />;
  if (state === 'skipped') return <SkipForward size={16} color="#9ca3af" />;
  return <Circle size={16} color="#9ca3af" />;
}

export function IngestionTracker({ ingestion, loading, onRetryStep, onRetry }: IngestionTrackerProps) {
  const [showDetails, setShowDetails] = useState(false);
  const { showSkeleton, timedOut } = useSkeletonLoading(Boolean(loading && !ingestion));

  if (!ingestion) {
    if (showSkeleton) return <IngestionTrackerSkeleton />;
    if (timedOut) return <div className="empty-state" role="alert"><b>Ingestion status timed out</b><span>The latest guide status is taking too long to load.</span><button className="textbtn" onClick={onRetry}>Retry</button></div>;
    if (loading) return null;
    return (
      <div className="guidebox" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <b style={{ fontSize: 13 }}>Ingestion pipeline</b>
          <span className="sub" style={{ fontSize: 12 }}>
            Waiting for a guide
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
          {STEP_ORDER.map((key) => (
            <div key={key} style={{ padding: 10, borderRadius: 8, border: '1px solid #ece6dc', opacity: 0.65 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <StepIcon state="waiting" />
                <span style={{ fontSize: 12, fontWeight: 600 }}>{STEP_LABELS[key]}</span>
              </div>
              <div className="sub" style={{ fontSize: 11 }}>waiting</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isDone = ingestion.status === 'ready';
  const stepsByKey = new Map(ingestion.steps.map((s) => [s.key, s]));
  const orderedSteps: IngestionStep[] = STEP_ORDER.map(
    (key) =>
      stepsByKey.get(key) || {
        key,
        label: STEP_LABELS[key],
        state: isDone ? 'done' : 'waiting',
      }
  );

  const failedStep = orderedSteps.find((s) => s.state === 'failed');

  if (isDone && !showDetails) {
    return (
      <div className="guidebox" style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CheckCircle2 size={18} color="#16a34a" />
            <div>
              <strong style={{ fontSize: 14 }}>Ingestion complete · 100%</strong>
              <div className="sub" style={{ fontSize: 12 }}>
                All 7 pipeline stages finished for {ingestion.filename} (v{ingestion.version}).
              </div>
            </div>
          </div>
          <button className="quiet" onClick={() => setShowDetails(true)}>
            Show details
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="guidebox" style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <strong style={{ fontSize: 14 }}>
            Ingestion pipeline · {ingestion.progress}%
          </strong>
          <span className="sub" style={{ marginLeft: 8, fontSize: 12 }}>
            {ingestion.status === 'processing'
              ? 'Processing…'
              : ingestion.status === 'failed'
              ? 'Failed'
              : 'Ready'}
          </span>
        </div>
        {isDone && (
          <button className="quiet" onClick={() => setShowDetails(false)}>
            Hide details
          </button>
        )}
      </div>

      {/* Progress bar */}
      <div
        style={{
          height: 6,
          borderRadius: 999,
          background: 'rgba(128, 128, 128, 0.15)',
          overflow: 'hidden',
          marginBottom: 14,
        }}
      >
        <div
          style={{
            height: '100%',
            width: '100%',
            transform: `scaleX(${Math.min(100, Math.max(0, ingestion.progress)) / 100})`,
            transformOrigin: 'left center',
            background: ingestion.status === 'failed' ? '#dc2626' : isDone ? '#16a34a' : '#2563eb',
            transition: 'transform 250ms ease',
          }}
        />
      </div>

      {/* 7-step horizontal stepper */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
          gap: 8,
        }}
      >
        {orderedSteps.map((step) => {
          const isFailed = step.state === 'failed';
          return (
            <div
              key={step.key}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: `1px solid ${
                  isFailed
                    ? 'rgba(220, 38, 38, 0.4)'
                    : step.state === 'running'
                    ? 'rgba(37, 99, 235, 0.4)'
                    : 'rgba(128, 128, 128, 0.2)'
                }`,
                background: isFailed ? 'rgba(220, 38, 38, 0.05)' : 'transparent',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <StepIcon state={step.state || 'waiting'} />
                <span style={{ fontSize: 12, fontWeight: 600 }}>{step.label || (step.key ? STEP_LABELS[step.key] : '')}</span>
              </div>
              <div className="sub" style={{ fontSize: 11, textTransform: 'capitalize' }}>
                {step.state}
                {step.duration_ms ? ` · ${(step.duration_ms / 1000).toFixed(1)}s` : ''}
              </div>
              {step.detail && (
                <div className="sub" style={{ fontSize: 11, marginTop: 2 }}>
                  {step.detail}
                </div>
              )}
              {isFailed && onRetryStep && (
                <button
                  className="quiet"
                  style={{ marginTop: 6, padding: '3px 6px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  onClick={() => step.key && onRetryStep(step.key)}
                  disabled={loading}
                >
                  <RotateCcw size={12} /> Retry from this step
                </button>
              )}
            </div>
          );
        })}
      </div>

      {failedStep?.error && (
        <p style={{ marginTop: 10, marginBottom: 0, fontSize: 12, color: '#dc2626' }}>
          Error at {failedStep.label || (failedStep.key ? STEP_LABELS[failedStep.key] : 'ingestion')}: {failedStep.error}
        </p>
      )}
    </div>
  );
}
