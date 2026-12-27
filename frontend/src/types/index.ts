export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin' | string;
  created_at: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface BallEvent {
  type: 'ball';
  id: string;
  seq: number;
  match_id: string;
  match_cycle_id: string;
  innings_id: string;
  innings: number;
  innings_number: number;
  over_number: number;
  ball_in_over: number;
  display_over: string;
  striker_id: string;
  striker_name: string;
  non_striker_id: string;
  non_striker_name: string;
  bowler_id: string;
  bowler_name: string;
  batter_runs: number;
  extra_runs: number;
  total_runs: number;
  extra_type: 'none' | 'wide' | 'no_ball' | string;
  is_legal: boolean;
  is_wicket: boolean;
  wicket_type: string | null;
  dismissed_player_id: string | null;
  dismissed_player_name: string | null;
  event_code: string;
  commentary: string | null;
  commentary_source: 'pending' | 'ai' | 'fallback' | string;
  over_completed: boolean;
  innings_completed: boolean;
  match_completed: boolean;
  score?: number;
  wickets?: number;
  legal_balls?: number;
  overs?: string;
  crr?: number;
  rrr?: number | null;
  target?: number | null;
  result_summary?: string | null;
  created_at: string;
}

export interface CommentaryUpdateEvent {
  type: 'commentary_update';
  match_id: string;
  seq: number;
  commentary: string;
  commentary_source: 'ai' | 'fallback' | string;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  username: string;
  total_points: number;
  correct_predictions: number;
  total_predictions: number;
}

export interface LeaderboardUpdateEvent {
  type: 'leaderboard_update';
  match_id: string;
  leaderboard: LeaderboardEntry[];
}

export interface ChatMessage {
  type?: 'chat';
  id: string;
  match_id: string;
  match_cycle_id: string | null;
  user_id: string;
  user_name: string;
  text: string;
  created_at: string;
}

export interface InningsSummaryAI {
  innings_number: number;
  summary_text: string;
  highlights: string[];
  source: 'ai' | 'fallback' | string;
  created_at?: string;
}

export interface InningsSummaryEvent extends InningsSummaryAI {
  type: 'innings_summary';
  match_id: string;
}

export type ServerWSEvent =
  | BallEvent
  | CommentaryUpdateEvent
  | LeaderboardUpdateEvent
  | ChatMessage
  | InningsSummaryEvent
  | { type: 'pong' };

export interface BatterRow {
  player_id: string;
  name: string;
  role: string;
  batting_order: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strike_rate: number;
  dismissal_status: string;
  is_out: boolean;
  is_batting: boolean;
  is_striker: boolean;
  is_non_striker: boolean;
  has_batted: boolean;
}

export interface BowlerRow {
  player_id: string;
  name: string;
  legal_balls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  is_current_bowler: boolean;
}

export interface FallOfWicket {
  wicket_number: number;
  score: number;
  overs: string;
  batter_name: string;
}

export interface OverProgressionPoint {
  over: number;
  runs: number;
  cumulative_runs: number;
  wickets: number;
}

export interface InningsScorecard {
  innings_id: string;
  innings_number: number;
  batting_team: string;
  batting_team_short: string;
  bowling_team: string;
  bowling_team_short: string;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  extras: number;
  wides: number;
  no_balls: number;
  target_runs: number | null;
  runs_needed: number | null;
  balls_remaining: number | null;
  crr: number;
  rrr: number | null;
  status: 'live' | 'completed' | string;
  batting: BatterRow[];
  bowling: BowlerRow[];
  yet_to_bat: { player_id: string; name: string; role: string }[];
  fall_of_wickets: FallOfWicket[];
  partnership: { runs: number; balls: number };
  over_progression: OverProgressionPoint[];
}

export interface ShortInningsSummary {
  innings_number: number;
  batting_team: string;
  batting_team_short: string;
  runs: number;
  wickets: number;
  overs: string;
  status: string;
}

export interface MatchSummary {
  id: string;
  title: string;
  team_a: string;
  team_a_short: string;
  team_b: string;
  team_b_short: string;
  overs_limit: number;
  is_demo: boolean;
  status: 'live' | 'paused' | 'completed' | string;
  last_seq: number;
  current_cycle_id: string | null;
  cycle_number: number | null;
  current_innings_no: number;
  target_runs: number | null;
  result_summary: string | null;
  score: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  crr: number;
  rrr: number | null;
  batting_team: string;
  bowling_team: string;
  innings_summaries_short: ShortInningsSummary[];
  recent_balls: BallEvent[];
  updated_at: string;
}

export interface MatchDetail extends MatchSummary {
  innings: InningsScorecard[];
  ai_innings_summaries: InningsSummaryAI[];
  next_predictable_over: { innings: number; over: number } | null;
  started_overs: Record<string, number[]>;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  id: string;
  match_id: string;
  match_cycle_id: string;
  innings: number;
  innings_number: number;
  over: number;
  over_number: number;
  bucket: PredictionBucket;
  actual_runs: number | null;
  points: number | null;
  is_correct: boolean | null;
  status: 'pending' | 'scored' | 'void' | string;
  created_at: string;
  scored_at: string | null;
}

export interface AdminStatusResponse {
  simulator_running: boolean;
  last_tick_at: string | null;
  total_ws_connections: number;
  matches: {
    id: string;
    title: string;
    status: string;
    last_seq: number;
    ws_connections: number;
  }[];
}
