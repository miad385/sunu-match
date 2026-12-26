import { describe, expect, it } from 'vitest';
import {
  computePlayerRadarAxes,
  computePlayerRating,
  DEFAULT_RATING_CONFIG,
  positionBucket,
  ratingBadgeTone,
} from '../src/lib/playerRating';
import { splitUpcomingAndPlayed } from '../src/services/dashboardService';

describe('Lot B — Moteur de notation joueur (/10) & Dashboard', () => {
  it('classe les postes FR/EN dans les 4 familles tactiques', () => {
    expect(positionBucket('Gardien de but')).toBe('GK');
    expect(positionBucket('Défenseur central')).toBe('DEF');
    expect(positionBucket('Latéral droit')).toBe('DEF');
    expect(positionBucket('Milieu relayeur')).toBe('MID');
    expect(positionBucket('Attaquant de pointe')).toBe('ATT');
    expect(positionBucket('Ailier gauche')).toBe('ATT');
  });

  it('calcule une note réaliste et explicable pondérée par poste', () => {
    const baseline = computePlayerRating({ position: 'Milieu', minutes: 60 });
    expect(baseline.score).toBe(6.0);
    expect(baseline.source).toBe('auto');

    const star = computePlayerRating({
      position: 'Attaquant',
      minutes: 90,
      goals: 2,
      assists: 1,
      shots_on: 3,
      passes: 25,
      passes_ok: 21,
      duels: 8,
      duels_won: 5,
      fouls: 1,
      distance_m: 9800,
    });
    expect(star.score).toBeGreaterThanOrEqual(8.5);
    expect(star.score).toBeLessThanOrEqual(10.0);
    expect(star.tier).toBe('exceptionnel');
    expect(star.breakdown.length).toBeGreaterThanOrEqual(3);

    // Un défenseur qui marque un but reçoit un bonus supérieur à un milieu
    const defGoal = computePlayerRating({ position: 'Défenseur', minutes: 90, goals: 1 });
    const midGoal = computePlayerRating({ position: 'Milieu', minutes: 90, goals: 1 });
    expect(defGoal.score).toBeGreaterThan(midGoal.score);
  });

  it('amortit une apparition courte (< 20 min) et respecte la surcharge Super Admin', () => {
    const cameo = computePlayerRating({ position: 'Attaquant', minutes: 6, goals: 1 });
    const full = computePlayerRating({ position: 'Attaquant', minutes: 60, goals: 1 });
    expect(cameo.score).toBeLessThan(full.score);

    const overridden = computePlayerRating({
      position: 'Milieu',
      minutes: 70,
      goals: 0,
      admin_rating: 8.5,
      rating_note: 'Patron au milieu',
    });
    expect(overridden.score).toBe(8.5);
    expect(overridden.autoScore).toBe(6.0);
    expect(overridden.source).toBe('manual');
    expect(overridden.confidence).toBe(1.0);
    expect(overridden.note).toBe('Patron au milieu');
  });

  it('réagit immédiatement à un changement de barème Super Admin', () => {
    const customConfig = {
      ...DEFAULT_RATING_CONFIG,
      base_score: 6.5,
      weights: { ...DEFAULT_RATING_CONFIG.weights, goal: 1.5 },
    };
    const r = computePlayerRating({ position: 'Milieu', minutes: 90, goals: 1 }, customConfig);
    expect(r.score).toBeGreaterThan(8.0);
    expect(ratingBadgeTone(r.score)).toContain('emerald');
  });

  it('calcule les 5 axes du radar joueur entre 0 et 100', () => {
    const axes = computePlayerRadarAxes([
      { goals: 1, shots_on: 2, passes: 30, passes_ok: 25, assists: 1, duels: 10, duels_won: 7, minutes: 90, distance_m: 9600, fouls: 1 },
    ]);
    expect(axes).toHaveLength(5);
    for (const a of axes) {
      expect(a.value).toBeGreaterThanOrEqual(0);
      expect(a.value).toBeLessThanOrEqual(100);
    }
  });

  it('sépare proprement les matchs à venir et joués sur le dashboard', () => {
    const now = Date.parse('2026-12-26T13:00:00Z');
    const res = splitUpcomingAndPlayed(
      [
        { id: '1', status: 'draft', kickoff_at: '2026-12-27T17:00:00Z', created_at: '2026-12-26T10:00:00Z', score_a: 0, score_b: 0, home: 'SN Boys A', away: 'SN Boys B' },
        { id: '2', status: 'ready', kickoff_at: '2026-12-20T17:00:00Z', created_at: '2026-12-20T15:00:00Z', score_a: 3, score_b: 2, home: 'SN Boys A', away: 'SN Boys B' },
      ],
      now,
    );
    expect(res.upcoming.map((m) => m.id)).toEqual(['1']);
    expect(res.played.map((m) => m.id)).toEqual(['2']);
  });
});
