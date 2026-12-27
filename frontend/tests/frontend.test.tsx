import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BallChip } from '../src/components/common/BallChip';
import { ConnectionBadge } from '../src/components/common/ConnectionBadge';
import { LeaderboardPanel } from '../src/components/leaderboard/LeaderboardPanel';
import { useMatchStore } from '../src/store/matchStore';
import { getBallChipStyle, getInitials } from '../src/utils/cricket';
import type { BallEvent } from '../src/types';

function makeBall(seq: number, overrides: Partial<BallEvent> = {}): BallEvent {
  return {
    type: 'ball',
    id: `b-${seq}`,
    seq,
    match_id: 'demo',
    match_cycle_id: 'cycle-1',
    innings_id: 'inn-1',
    innings: 1,
    innings_number: 1,
    over_number: 1,
    ball_in_over: seq,
    display_over: `0.${seq}`,
    striker_id: 'p1',
    striker_name: 'Rohan Deshmukh',
    non_striker_id: 'p2',
    non_striker_name: 'Aarav Kulkarni',
    bowler_id: 'b1',
    bowler_name: 'Deepak Tiwari',
    batter_runs: 1,
    extra_runs: 0,
    total_runs: 1,
    extra_type: 'none',
    is_legal: true,
    is_wicket: false,
    wicket_type: null,
    dismissed_player_id: null,
    dismissed_player_name: null,
    event_code: '1',
    commentary: '1 run taken.',
    commentary_source: 'fallback',
    over_completed: false,
    innings_completed: false,
    match_completed: false,
    score: seq,
    wickets: 0,
    legal_balls: seq,
    overs: `0.${seq}`,
    crr: 6.0,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('Krikbuzz Live Frontend Unit Tests', () => {
  beforeEach(() => {
    useMatchStore.getState().resetForMatch('demo');
  });

  it('computes initials and ball chip styles accurately', () => {
    expect(getInitials('Rohan Deshmukh')).toBe('RD');
    expect(getBallChipStyle({ event_code: 'W', is_wicket: true, extra_type: 'none', batter_runs: 0 })).toContain('bg-red-500');
    expect(getBallChipStyle({ event_code: '6', is_wicket: false, extra_type: 'none', batter_runs: 6 })).toContain('bg-purple-500');
    expect(getBallChipStyle({ event_code: '4', is_wicket: false, extra_type: 'none', batter_runs: 4 })).toContain('bg-emerald-500');
    expect(getBallChipStyle({ event_code: 'WD', is_wicket: false, extra_type: 'wide', batter_runs: 0 })).toContain('bg-orange-500');
    expect(getBallChipStyle({ event_code: 'NB', is_wicket: false, extra_type: 'no_ball', batter_runs: 0 })).toContain('bg-amber-400');
  });

  it('deduplicates balls and detects sequence gaps in matchStore', () => {
    const store = useMatchStore.getState();
    expect(store.ingestBall(makeBall(1))).toEqual({ inserted: true, gap: false });
    expect(store.ingestBall(makeBall(1))).toEqual({ inserted: false, gap: false });
    expect(store.ingestBall(makeBall(2))).toEqual({ inserted: true, gap: false });
    expect(store.ingestBall(makeBall(5))).toEqual({ inserted: true, gap: true });
    expect(useMatchStore.getState().balls.map((b) => b.seq)).toEqual([1, 2, 5]);
    expect(useMatchStore.getState().lastSeq).toBe(5);
  });

  it('updates commentary in place without creating duplicate deliveries', () => {
    const store = useMatchStore.getState();
    store.ingestBall(makeBall(10, { commentary: 'Fallback line' }));
    store.updateCommentary(10, 'AI factual line.', 'ai');
    const balls = useMatchStore.getState().balls;
    expect(balls).toHaveLength(1);
    expect(balls[0].commentary).toBe('AI factual line.');
    expect(balls[0].commentary_source).toBe('ai');
  });

  it('renders BallChip and honest ConnectionBadge states', () => {
    render(
      <>
        <BallChip ball={makeBall(3, { event_code: '6', batter_runs: 6 })} />
        <ConnectionBadge state="offline" />
        <ConnectionBadge state="reconnecting" />
      </>
    );
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByText('Reconnecting')).toBeInTheDocument();
  });

  it('renders leaderboard entries with top ranks', () => {
    useMatchStore.getState().setLeaderboard([
      {
        rank: 1,
        user_id: 'u1',
        username: 'Aarav',
        total_points: 30,
        correct_predictions: 3,
        total_predictions: 4,
      },
    ]);
    render(
      <MemoryRouter>
        <LeaderboardPanel />
      </MemoryRouter>
    );
    expect(screen.getByText('Aarav')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('3/4 exact')).toBeInTheDocument();
  });
});
