import type { CSSProperties, ReactNode } from 'react';
import './skeleton.css';

export interface SkeletonProps {
  className?: string;
  /** A layout value such as `12rem` or `50%`. */
  width?: CSSProperties['width'];
  height?: CSSProperties['height'];
  style?: CSSProperties;
}

/** A decorative loading block. Put it inside a SkeletonRegion to announce loading accessibly. */
export function Skeleton({ className = '', width, height, style }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={`vg-skeleton ${className}`.trim()}
      style={{ width, height, ...style }}
    />
  );
}

export function SkeletonRegion({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`vg-skeleton-region ${className}`.trim()} aria-busy="true">
      <span className="vg-sr-only" role="status">Loading…</span>
      {children}
    </div>
  );
}
