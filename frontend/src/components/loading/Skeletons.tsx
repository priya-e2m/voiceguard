import { Skeleton, SkeletonRegion } from '../ui/Skeleton';
import './skeletons.css';

function Lines({ widths, gap = 8 }: { widths: number[]; gap?: number }) {
  return <span className="vg-skeleton-lines" style={{ gap }}>
    {widths.map((width, index) => <Skeleton key={index} width={`${width}%`} height={10} />)}
  </span>;
}

function CardShape({ compact = false }: { compact?: boolean }) {
  return <div className={`vg-skeleton-client-card${compact ? ' is-compact' : ''}`}>
    <Skeleton className="vg-skeleton-avatar" width={38} height={38} />
    <span className="vg-skeleton-client-copy"><Skeleton width="58%" height={13} /><Skeleton width="83%" height={10} /></span>
    <Skeleton className="vg-skeleton-client-chip" width={74} height={22} />
    <span className="vg-skeleton-client-metrics"><Skeleton width={42} height={10} /><Skeleton width={55} height={10} /></span>
  </div>;
}

export function ClientCardSkeleton() {
  return <SkeletonRegion className="vg-skeleton-client-region"><CardShape /></SkeletonRegion>;
}

export function ClientsGridSkeleton({ count = 6 }: { count?: number }) {
  return <SkeletonRegion className="vg-skeleton-client-page">
    <div className="title-row">
      <div className="vg-skeleton-client-heading"><Skeleton width={94} height={9} /><Skeleton width={142} height={38} /><Skeleton width={282} height={12} /></div>
      <Skeleton width={120} height={41} />
    </div>
    <div className="vg-skeleton-client-tools"><Skeleton width={190} height={34} /><Skeleton width={96} height={34} /><Skeleton width={72} height={34} /></div>
    <div className="client-list">
      {Array.from({ length: count }, (_, i) => <div className="vg-skeleton-client-row" key={i}>
        <Skeleton className="vg-skeleton-avatar" width={35} height={35} />
        <span className="vg-skeleton-client-copy"><Skeleton width={`${45 + i % 3 * 8}%`} height={13} /><Skeleton width="75%" height={10} /></span>
        <Skeleton className="vg-skeleton-client-chip" width={68} height={23} />
        <Skeleton width={42} height={11} /><Skeleton width={56} height={11} />
        <Skeleton width={36} height={11} /><Skeleton width={80} height={11} />
        <Skeleton width={91} height={12} /><Skeleton width={76} height={12} />
      </div>)}
    </div>
  </SkeletonRegion>;
}

export function WorkspaceHeaderSkeleton() {
  return <SkeletonRegion className="vg-skeleton-workspace-head">
    <span className="vg-skeleton-workspace-title"><Skeleton width={88} height={9} /><Skeleton width="min(19rem, 65vw)" height={30} /><Skeleton width="min(31rem, 86vw)" height={12} /></span>
    <span className="vg-skeleton-workspace-stats"><Skeleton width={86} height={24} /><Skeleton width={76} height={12} /></span>
  </SkeletonRegion>;
}

export function TabsSkeleton({ count = 5 }: { count?: number }) {
  return <SkeletonRegion className="vg-skeleton-tabs"><div className="vg-skeleton-tabs-row">
    {Array.from({ length: count }, (_, i) => <Skeleton key={i} width={[68, 84, 72, 92, 76][i % 5]} height={34} />)}
  </div></SkeletonRegion>;
}

export function DraftsTableSkeleton({ rows = 5 }: { rows?: number }) {
  return <SkeletonRegion className="vg-skeleton-table-region"><div className="vg-skeleton-table-wrap">
    <div className="vg-skeleton-draft-table-head">{["26%", "13%", "10%", "9%", "10%", "16%", "6%"].map((width, i) => <Skeleton key={i} width={width} height={10} />)}</div>
    {Array.from({ length: rows }, (_, i) => <div className="vg-skeleton-draft-row" key={i}>
      <span><Skeleton width={`${58 + (i % 3) * 9}%`} height={13} /><Skeleton width="38%" height={9} /></span>
      <Skeleton width={74} height={21} /><Skeleton width={30} height={11} /><Skeleton width={37} height={13} />
      <Skeleton width={48} height={11} /><Skeleton width={65} height={11} /><Skeleton width={24} height={10} />
    </div>)}
  </div></SkeletonRegion>;
}

export function DraftCardSkeleton() {
  return <SkeletonRegion className="vg-skeleton-draft-card"><Skeleton width="68%" height={15} /><Skeleton width="91%" height={10} /><Skeleton width="78%" height={10} /><span><Skeleton width={62} height={20} /><Skeleton width={48} height={10} /></span></SkeletonRegion>;
}

function SuggestionCardSkeleton() {
  return <div className="vg-skeleton-suggestion">
    <Skeleton width={70} height={20} /><Skeleton width="76%" height={6} />
    <Lines widths={[96, 78, 53]} />
    <div><Skeleton width={68} height={27} /><Skeleton width={68} height={27} /></div>
  </div>;
}

export function EditorSkeleton({ suggestions = 3 }: { suggestions?: number }) {
  return <SkeletonRegion className="vg-skeleton-editor">
    <div className="vg-skeleton-editor-heading"><Skeleton width="38%" height={24} /><Skeleton width={84} height={26} /></div>
    <div className="vg-skeleton-editor-toolbar">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} width={i % 3 === 0 ? 27 : 19} height={19} />)}</div>
    <div className="vg-skeleton-editor-columns">
      <div className="vg-skeleton-editor-paper"><Skeleton width="54%" height={17} />
        <Lines widths={[100, 91, 96, 63]} /><Lines widths={[88, 100, 74, 95, 51]} />
        <Lines widths={[98, 83, 100, 58]} />
      </div>
      <aside className="vg-skeleton-editor-aside">{Array.from({ length: Math.max(3, Math.min(4, suggestions)) }, (_, i) => <SuggestionCardSkeleton key={i} />)}</aside>
    </div>
  </SkeletonRegion>;
}

export function IngestionTrackerSkeleton() {
  return <SkeletonRegion className="vg-skeleton-ingestion">{Array.from({ length: 7 }, (_, i) => <div className="vg-skeleton-ingestion-step" key={i}>
    <Skeleton width={27} height={27} /><Skeleton width="43%" height={12} /><Skeleton width={64} height={10} /><Skeleton width={31} height={10} />
  </div>)}</SkeletonRegion>;
}

export function RulesTableSkeleton({ rows = 4 }: { rows?: number }) {
  return <SkeletonRegion className="vg-skeleton-simple-list">{Array.from({ length: rows }, (_, i) => <div key={i}><Skeleton width={83} height={20} /><span><Skeleton width={`${57 + i * 7}%`} height={12} /><Skeleton width="39%" height={9} /></span><Skeleton width={82} height={28} /></div>)}</SkeletonRegion>;
}

export function ChunkListSkeleton({ rows = 5 }: { rows?: number }) {
  return <SkeletonRegion className="vg-skeleton-chunks">{Array.from({ length: rows }, (_, i) => <div key={i}><Skeleton width="37%" height={14} /><Lines widths={[100, 94 - i * 3, 69]} /></div>)}</SkeletonRegion>;
}

export function ActivityTimelineSkeleton({ rows = 4 }: { rows?: number }) {
  return <SkeletonRegion className="vg-skeleton-activity">{Array.from({ length: rows }, (_, i) => <div key={i}><Skeleton width={30} height={30} /><span><Skeleton width={`${48 + (i % 3) * 14}%`} height={12} /><Skeleton width={75} height={9} /></span></div>)}</SkeletonRegion>;
}

export function InsightsSkeleton() {
  return <SkeletonRegion className="vg-skeleton-insights"><div className="vg-skeleton-insights-stats">{Array.from({ length: 4 }, (_, i) => <div key={i}><Skeleton width="62%" height={10} /><Skeleton width="34%" height={23} /></div>)}</div>
    <div className="vg-skeleton-insights-chart"><Skeleton width={110} height={13} /><div>{[36, 64, 47, 79, 58, 88, 51, 70].map((height, i) => <Skeleton key={i} width={24} height={`${height}%`} />)}</div></div>
  </SkeletonRegion>;
}

export function HistoryTableSkeleton({ rows = 5 }: { rows?: number }) {
  return <SkeletonRegion className="vg-skeleton-history">{Array.from({ length: rows }, (_, i) => <div key={i}><Skeleton width={31} height={31} /><span><Skeleton width={`${54 + (i % 2) * 16}%`} height={12} /><Skeleton width="43%" height={9} /></span><Skeleton width={82} height={20} /><Skeleton width={74} height={11} /><Skeleton width={24} height={18} /></div>)}</SkeletonRegion>;
}

export function VersionDrawerSkeleton() {
  return <SkeletonRegion className="vg-skeleton-version-drawer"><Skeleton width="44%" height={18} />{Array.from({ length: 4 }, (_, i) => <div key={i}><Skeleton width={34} height={34} /><span><Skeleton width={`${53 + i * 7}%`} height={12} /><Skeleton width="41%" height={9} /></span><Skeleton width={58} height={25} /></div>)}</SkeletonRegion>;
}

export function SettingsClientsTableSkeleton({ rows = 5 }: { rows?: number }) {
  return <SkeletonRegion className="vg-skeleton-settings">{Array.from({ length: rows }, (_, i) => <div key={i}><Skeleton width={36} height={36} /><span><Skeleton width={`${40 + i % 3 * 8}%`} height={13} /><Skeleton width="29%" height={9} /></span><Skeleton width={76} height={21} /><Skeleton width={64} height={27} /></div>)}</SkeletonRegion>;
}

export function ScoreRingSkeleton() {
  return <SkeletonRegion className="vg-skeleton-score"><Skeleton width={94} height={94} /><span><Skeleton width={62} height={11} /><Skeleton width={84} height={21} /></span></SkeletonRegion>;
}

export function AuthPageSkeleton() {
  return <SkeletonRegion className="vg-skeleton-auth"><div><Skeleton width={142} height={21} /><Skeleton width={188} height={32} /><Skeleton width="100%" height={44} /><Skeleton width="100%" height={44} /><Skeleton width={112} height={42} /></div></SkeletonRegion>;
}
