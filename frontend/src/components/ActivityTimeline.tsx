import { Archive, CheckCircle2, FilePlus2, RotateCcw, Sparkles, Upload } from 'lucide-react';
import type { ActivityEvent } from '../services/api';
import {useEffect,useState} from 'react';
import { ActivityTimelineSkeleton } from './loading/Skeletons';
import { useSkeletonLoading } from './loading/useSkeletonLoading';

function RelativeTime({date}:{date:string}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
  const minutes=Math.round((new Date(date).getTime()-now)/60000);
  const [amount,unit]:[number,Intl.RelativeTimeFormatUnit]=Math.abs(minutes)<60?[minutes,'minute']:Math.abs(minutes)<1440?[Math.round(minutes/60),'hour']:[Math.round(minutes/1440),'day'];
  return <time dateTime={date} title={new Date(date).toLocaleString()}>{new Intl.RelativeTimeFormat(undefined,{numeric:'auto'}).format(amount,unit)}</time>;
}

interface ActivityTimelineProps {
  events: ActivityEvent[];
  loading?: boolean;
  hasLoaded?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSelectDraft?: (draftId: string) => void;
}

function eventIcon(type: ActivityEvent['type']) {
  switch (type) {
    case 'draft_created':
      return <FilePlus2 size={14} />;
    case 'draft_finalized':
      return <CheckCircle2 size={14} />;
    case 'draft_archived':
      return <Archive size={14} />;
    case 'version_restored':
    case 'draft_restored':
      return <RotateCcw size={14} />;
    case 'guide_uploaded':
      return <Upload size={14} />;
    default:
      return <Sparkles size={14} />;
  }
}

export function ActivityTimeline({ events, loading, hasLoaded = false, error, onRetry, onSelectDraft }: ActivityTimelineProps) {
  const { showSkeleton, timedOut } = useSkeletonLoading(Boolean(loading && !hasLoaded));
  if (showSkeleton) {
    return <ActivityTimelineSkeleton />;
  }

  if ((!hasLoaded && error) || (timedOut && !hasLoaded)) {
    const detail = error || 'The request took too long. Please try again.';
    return <div className="empty-state" role="alert">
      <b>{timedOut && !error ? 'Activity loading timed out' : 'Could not load activity'}</b><span>{detail}</span>
      <div><button className="textbtn" onClick={onRetry}>Retry</button><button className="textbtn" onClick={() => void navigator.clipboard?.writeText(detail)}>Copy details</button></div>
    </div>;
  }

  if (loading && !hasLoaded) return null;

  if (!events.length) {
    return (
      <div className="empty-state">
        {loading && <span role="status">Updating activity…</span>}
        {error && hasLoaded && <span role="status">Could not refresh activity. Showing saved results.</span>}
        <b>No activity yet</b>
        <span>Draft edits, reviews, and version restores will appear here.</span>
      </div>
    );
  }

  return (
    <div className="activity-timeline" aria-busy={loading || undefined}>
      {loading && <span className="sub" role="status">Updating activity…</span>}
      {error && <span className="sub" role="status">Could not refresh activity. Showing saved results.</span>}
      {events.map((ev) => (
        <div key={ev.id} className="activity-item">
          <div className="activity-icon">{eventIcon(ev.type)}</div>
          <div className="activity-body">
            <div className="activity-summary">
              <b>{ev.actor}</b> {ev.summary}
            </div>
            <div className="activity-meta">
              <RelativeTime date={ev.created_at}/>
              {ev.draft_id && onSelectDraft && (
                <button className="textbtn" onClick={() => onSelectDraft(ev.draft_id!)}>
                  Open draft
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
