// Shapes of the precomputed static data under public/data/,
// produced by scripts/export_static_site_data.py.

export interface IndexTeam {
  key: string;
  season: number;
  city: string;
  name: string;
  franchiseId: number;
  madePlayoffs: boolean;
  wins: number;
  losses: number;
  netRating: number;
  offRating: number;
  defRating: number;
  pace: number;
  trueShooting: number;
}

/** The model release that produced this export (see models/releases/). */
export interface ReleaseInfo {
  version: string;
  purpose: string;
  /** True when a matchup with a non-playoff team is outside the model's training data (hist-v1 only). */
  nonPlayoffExtrapolation?: boolean;
}

export interface HomeCourtEffect {
  /** The home team's win odds are multiplied by this. */
  oddsMultiplier: number;
  /** Points added to the home team's projected margin. */
  margin: number;
}

export interface IndexData {
  generated: string;
  release: ReleaseInfo;
  /** What the model learned home court is worth; null when it is not one fixed amount. */
  homeCourt?: HomeCourtEffect | null;
  teams: IndexTeam[];
}

export interface OpponentResult {
  /** This team's neutral-court win probability against the opponent. */
  p: number;
  /** This team's projected margin against the opponent (positive = wins by that much). */
  m: number;
}

export interface TeamFile {
  key: string;
  opponents: Record<string, OpponentResult>;
}
