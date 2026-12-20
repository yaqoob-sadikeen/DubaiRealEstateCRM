// Placeholder outlines shown while something loads, instead of "Loading…": the
// shape of what's coming, with a soft shimmer (none when the device asks for
// reduced motion). Desktop and phone; colours from the theme tokens.

export function SkeletonLine({ width = '100%', height = 12 }: { width?: string; height?: number }) {
  return <span className="skeleton-block block rounded-md" style={{ width, height }} />
}

/** A lead's timeline: icon, title line and two lines of notes, three times. */
export function TimelineSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-list" role="status" aria-label="Loading history">
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          <span className="skeleton-block skeleton-dot" />
          <span className="flex flex-1 flex-col gap-2">
            <SkeletonLine width="38%" />
            <SkeletonLine width="92%" height={10} />
            <SkeletonLine width="64%" height={10} />
          </span>
        </div>
      ))}
    </div>
  )
}

/** A list of cards or rows (leads, tasks, devices…). */
export function ListSkeleton({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="skeleton-list" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          <span className="flex flex-1 flex-col gap-2">
            <SkeletonLine width={`${60 - (index % 3) * 12}%`} />
            <SkeletonLine width="40%" height={10} />
          </span>
        </div>
      ))}
    </div>
  )
}
