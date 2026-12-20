import type { LeadScore } from '@/lib/lead-score'

const TONE: Record<LeadScore['label'], string> = {
  Hot: 'bg-[var(--tone-red-bg)] text-[var(--tone-red-fg)]',
  Warm: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-fg)]',
  Cold: 'bg-[var(--tone-blue-bg)] text-[var(--tone-blue-fg)]',
}

/** "Hot 72" pill; hover (or a screen reader) gives the reasons behind the score. */
export function LeadScoreBadge({ score, className = '' }: { score: LeadScore | null | undefined; className?: string }) {
  if (!score) return null
  const why = score.reasons.join(' · ')
  return (
    <span
      className={`lead-score inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[length:calc(11px*var(--text-scale))] font-bold whitespace-nowrap ${TONE[score.label]} ${className}`}
      title={why}
      aria-label={`${score.label} lead, score ${score.score}: ${why}`}
      data-label={score.label}
    >
      {score.label} {score.score}
    </span>
  )
}
