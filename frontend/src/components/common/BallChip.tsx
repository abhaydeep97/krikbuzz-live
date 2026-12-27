import type { BallEvent } from '../../types';
import { getBallAriaLabel, getBallChipStyle } from '../../utils/cricket';

interface BallChipProps {
  ball: BallEvent;
  size?: 'sm' | 'md';
}

export function BallChip({ ball, size = 'md' }: BallChipProps) {
  const dims = size === 'sm' ? 'h-7 min-w-[28px] px-1 text-[11px]' : 'h-8 min-w-[32px] px-1.5 text-xs';
  return (
    <span
      aria-label={getBallAriaLabel(ball)}
      title={`${ball.display_over}: ${ball.commentary ?? ball.event_code}`}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-bold tabular-nums transition-transform ${dims} ${getBallChipStyle(ball)}`}
    >
      {ball.event_code}
    </span>
  );
}
