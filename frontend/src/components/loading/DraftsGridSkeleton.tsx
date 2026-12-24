import { Skeleton, SkeletonRegion } from '../ui/Skeleton';
import './drafts-grid-skeleton.css';

export function DraftsGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <SkeletonRegion className="vg-drafts-grid-skeleton">
      {Array.from({ length: count }, (_, index) => (
        <article className="vg-drafts-grid-skeleton-card" key={index}>
          <Skeleton width={index % 2 ? '54%' : '68%'} height={15} />
          <Skeleton width="91%" height={10} />
          <Skeleton width="78%" height={10} />
          <span><Skeleton width={62} height={20} /><Skeleton width={48} height={10} /></span>
        </article>
      ))}
    </SkeletonRegion>
  );
}
