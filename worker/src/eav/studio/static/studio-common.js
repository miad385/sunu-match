/* Studio SUNU MATCH (C10, D-33) — fonctions partagées par le lecteur et le
 * rapport. Aucune dépendance externe : tout fonctionne hors ligne.
 * Exporté aussi pour Node (tests vitest). */
(function (root) {
  "use strict";

  var COLORS = { A: "#22c55e", B: "#3b82f6", autres: "#facc15", hors: "#9ca3af", inconnu: "#f8fafc" };

  function teamColor(label) {
    return COLORS[label] || COLORS.inconnu;
  }

  function fmtTime(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var m = Math.floor(s / 60);
    s = s % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  /** Indice de l'image analysée la plus proche avant ou à t_ms. */
  function frameAt(timeline, tMs) {
    var lo = 0, hi = timeline.length - 1, best = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (timeline[mid].t_ms <= tMs) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return best;
  }

  /** Statistiques CUMULÉES jusqu'à t_ms (lecture en temps réel). La
   * possession n'est donnée que si au moins 40 % du temps écoulé est
   * attribué — sinon « non mesurable », comme events.possession_share. */
  function statsAt(data, tMs) {
    var out = {
      A: { goals: 0, shots: 0, passes: 0, passes_failed: 0, xg: 0 },
      B: { goals: 0, shots: 0, passes: 0, passes_failed: 0, xg: 0 },
      possession: { A: null, B: null },
    };
    (data.events || []).forEach(function (e) {
      if (e.t_ms > tMs || !out[e.side]) return;
      var s = out[e.side];
      if (e.type === "goal") s.goals += 1;
      else if (e.type === "shot") { s.shots += 1; s.xg += e.xg || 0; }
      else if (e.type === "pass") s.passes += 1;
      else if (e.type === "pass_failed") s.passes_failed += 1;
    });
    var a = 0, b = 0, total = 0;
    (data.possession || []).forEach(function (p) {
      var end = Math.min(p.end_ms, tMs);
      if (end <= p.start_ms) return;
      var d = end - p.start_ms;
      total += d;
      if (p.side === "A") a += d; else if (p.side === "B") b += d;
    });
    var first = data.timeline && data.timeline.length ? data.timeline[0].t_ms : 0;
    var elapsed = Math.max(1, tMs - first);
    if (a + b > 0 && (a + b) / elapsed >= 0.4) {
      out.possession.A = Math.round((1000 * a) / (a + b)) / 10;
      out.possession.B = Math.round(1000 - (1000 * a) / (a + b)) / 10;
    }
    out.A.xg = Math.round(out.A.xg * 100) / 100;
    out.B.xg = Math.round(out.B.xg * 100) / 100;
    return out;
  }

  /** Terrain loué vu de dessus : lignes projetées (repère du match). */
  function drawPitch2D(ctx, data, w, h) {
    var L = data.meta.length_m, W = data.meta.width_m;
    ctx.fillStyle = "#14532d";
    ctx.fillRect(0, 0, w, h);
    if (!L || !W) {
      ctx.fillStyle = "#e5e7eb";
      ctx.font = "13px system-ui";
      ctx.fillText("Terrain loué non délimité : vue 2D non mesurable", 10, 20);
      return null;
    }
    var pad = 8, sx = (w - 2 * pad) / L, sy = (h - 2 * pad) / W;
    var tx = function (x) { return pad + x * sx; }, ty = function (y) { return pad + y * sy; };
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1;
    (data.template_local || []).forEach(function (s) {
      if (s[0] < -1 || s[0] > L + 1 || s[1] < -1 || s[1] > W + 1) return;
      ctx.beginPath(); ctx.moveTo(tx(s[0]), ty(s[1])); ctx.lineTo(tx(s[2]), ty(s[3])); ctx.stroke();
    });
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(tx(0), ty(0), L * sx, W * sy);
    return { tx: tx, ty: ty, sx: sx, sy: sy };
  }

  /** Carte de chaleur douce (thermique, ou teintée vert/bleu si A+B superposées). */
  function drawHeat(ctx, grid, w, h, color, tinted) {
    if (!grid || !grid.length || !grid[0] || !grid[0].length) return;
    var rows = grid.length, cols = grid[0].length, pad = 8;
    var cw = (w - 2 * pad) / cols, ch = (h - 2 * pad) / rows;
    var radius = Math.max(cw, ch) * 1.35;
    var tint = color === "#22c55e" ? "34,197,94" : color === "#3b82f6" ? "59,130,246" : "250,204,21";
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var v = grid[r][c];
        if (v <= 0) continue;
        var cx = pad + (c + 0.5) * cw, cy = pad + (r + 0.5) * ch;
        var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        if (tinted) {
          g.addColorStop(0, "rgba(" + tint + "," + Math.min(0.75, 0.22 + 0.52 * v) + ")");
          g.addColorStop(0.65, "rgba(" + tint + "," + (0.22 * v) + ")");
          g.addColorStop(1, "rgba(" + tint + ",0)");
        } else {
          var core = v >= 0.65 ? "rgba(239,68,68," + Math.min(0.85, 0.3 + 0.55 * v) + ")" : "rgba(249,115,22," + Math.min(0.75, 0.25 + 0.5 * v) + ")";
          g.addColorStop(0, core);
          g.addColorStop(0.55, "rgba(250,204,21," + (0.28 * v) + ")");
          g.addColorStop(1, "rgba(250,204,21,0)");
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Affichage honnête d'un chiffre : « non mesurable » si absent. */
  function fmtValue(v, unit) {
    if (v === null || v === undefined) return "non mesurable";
    return v + (unit ? " " + unit : "");
  }

  /** Utilise les images de la frise, y compris pour les anciens rapports arrondis. */
  function coverage(data) {
    var rows = data.timeline || [], terrain = 0, visible = 0, ground = 0;
    rows.forEach(function (frame) {
      if (frame.calibrated) terrain++;
      if (frame.ball) visible++;
      if (frame.calibrated && frame.ball_m) ground++;
    });
    var total = rows.length || 1;
    var terrainRate = rows.length ? terrain / total : Number(data.quality?.calibrated_rate || 0);
    return {terrain: terrainRate, ball: visible / total, ballGround: ground / total,
      groundMetrics: terrainRate >= 0.6, ballMetrics: terrainRate >= 0.6 && ground / total >= 0.4};
  }

  /** Garde visibles les très faibles taux sans les arrondir à zéro. */
  function fmtPercent(value) {
    if (value > 0 && value < 0.001) return "moins de 0,1 %";
    return new Intl.NumberFormat("fr-FR", {style: "percent", maximumFractionDigits: 1}).format(value);
  }

  /** Méthode de recalage en mots simples. */
  function calibLabel(m) {
    return { auto: "recalage automatique", landmarks: "repères touchés", reperes: "repères touchés", lines: "lignes du terrain",
             lignes: "lignes du terrain", spot: "poste connu", none: "aucun" }[m] || m || "—";
  }

  var api = { calibLabel: calibLabel, teamColor: teamColor, fmtTime: fmtTime, frameAt: frameAt, statsAt: statsAt,
              drawPitch2D: drawPitch2D, drawHeat: drawHeat, fmtValue: fmtValue,
              coverage: coverage, fmtPercent: fmtPercent, COLORS: COLORS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.StudioCommon = api;
})(typeof window !== "undefined" ? window : globalThis);
