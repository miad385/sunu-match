import { describe, expect, it } from 'vitest';
import {
  computeCountdown,
  defaultCheckinFromKickoff,
  googleMapsDirectionsUrl,
} from '../src/services/matchScheduleService';
import {
  esriSatelliteTileUrl,
  estimateZoneDimensions,
  haversineMeters,
  latLonToTileXY,
  measurePitchFromCorners,
  satelliteThumbUrl,
  tileXYToLatLon,
} from '../src/lib/satelliteGeo';

describe('Lot 2C — Check-in, compte à rebours et itinéraire match', () => {
  it('calcule une heure de check-in par défaut 30 min avant le coup d’envoi', () => {
    const res = defaultCheckinFromKickoff('2026-12-27T17:00', 30);
    expect(res).toBe('2026-12-27T16:30');
    expect(defaultCheckinFromKickoff('', 30)).toBe('');
  });

  it('calcule correctement les phases du compte à rebours (upcoming, soon, now, passed)', () => {
    const kickoff = '2026-12-27T17:00:00Z';

    const far = computeCountdown(kickoff, Date.parse('2026-12-26T14:00:00Z'));
    expect(far?.phase).toBe('upcoming');
    expect(far?.label).toContain('1 j');

    const soon = computeCountdown(kickoff, Date.parse('2026-12-27T16:40:00Z'));
    expect(soon?.phase).toBe('soon');
    expect(soon?.label).toBe('Dans 20 min');

    const now = computeCountdown(kickoff, Date.parse('2026-12-27T17:05:00Z'));
    expect(now?.phase).toBe('now');

    const passed = computeCountdown(kickoff, Date.parse('2026-12-27T18:00:00Z'));
    expect(passed?.phase).toBe('passed');
  });

  it('génère un lien Google Maps fiable depuis mapsUrl, lat/lon ou nom du complexe', () => {
    expect(
      googleMapsDirectionsUrl(14.713307, -17.462186, 'https://maps.app.goo.gl/sCnHQyQSTKfaHitMA'),
    ).toBe('https://maps.app.goo.gl/sCnHQyQSTKfaHitMA');

    expect(
      googleMapsDirectionsUrl(14.713307, -17.462186, null),
    ).toContain('destination=14.713307,-17.462186');

    expect(
      googleMapsDirectionsUrl(null, null, null, 'DSC Dakar'),
    ).toContain('query=DSC%20Dakar');

    expect(googleMapsDirectionsUrl(null, null, null, null)).toBeNull();
  });
});

describe('Lot 2D — Géodésie satellite 4 coins et dimensions de zones', () => {
  it('convertit aller-retour coordonnées GPS ↔ tuile Web Mercator avec précision', () => {
    const lat = 14.713307;
    const lon = -17.462186;
    const { x, y } = latLonToTileXY(lat, lon, 18);
    const back = tileXYToLatLon(x, y, 18);
    expect(back.lat).toBeCloseTo(lat, 5);
    expect(back.lon).toBeCloseTo(lon, 5);
    expect(esriSatelliteTileUrl(18, Math.floor(x), Math.floor(y))).toContain('server.arcgisonline.com');
    expect(satelliteThumbUrl(lat, lon, 17)).toContain('World_Imagery/MapServer/tile/17/');
  });

  it('mesure fidèlement un terrain ~105×68 m à partir de 4 coins GPS près de DSC Dakar', () => {
    const lat0 = 14.7133;
    const lon0 = -17.4622;
    const dLat = 105 / 111320;
    const dLon = 68 / (111320 * Math.cos((lat0 * Math.PI) / 180));

    const m = measurePitchFromCorners([
      { lat: lat0, lon: lon0 },
      { lat: lat0, lon: lon0 + dLon },
      { lat: lat0 + dLat, lon: lon0 + dLon },
      { lat: lat0 + dLat, lon: lon0 },
    ]);
    expect(m).not.toBeNull();
    expect(m!.length_m).toBeGreaterThan(104);
    expect(m!.length_m).toBeLessThan(106);
    expect(m!.width_m).toBeGreaterThan(67);
    expect(m!.width_m).toBeLessThan(69);
    expect(haversineMeters({ lat: lat0, lon: lon0 }, { lat: lat0 + dLat, lon: lon0 })).toBeCloseTo(105, 0);
  });

  it('calcule automatiquement les dimensions et le marquage des sous-terrains (complet, moitié, quart)', () => {
    expect(
      estimateZoneDimensions([[0, 0], [105, 0], [105, 68], [0, 68]], 105, 68),
    ).toEqual({ length_m: 105, width_m: 68, marking: 'full' });

    expect(
      estimateZoneDimensions([[0, 0], [52.5, 0], [52.5, 68], [0, 68]], 105, 68),
    ).toEqual({ length_m: 68, width_m: 52.5, marking: 'half' });

    expect(
      estimateZoneDimensions([[0, 0], [52.5, 0], [52.5, 34], [0, 34]], 105, 68),
    ).toEqual({ length_m: 52.5, width_m: 34, marking: 'small' });
  });
});
