import {
  ArrowRight,
  Compass,
  FileVideo,
  Flame,
  Pause,
  Play,
  Smartphone,
  Upload,
  Users,
  Video,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";

import { frameAt, teamColor, type TimelineRow } from "../lib/analysis";
import { drawHeat, drawPitch2D } from "../lib/pitchDraw";
import rawDemoJson from "./assets/media/demo.json";
import { useI18n } from "./i18n";
import { LANDING_MEDIA } from "./media";
import { SectionHeading } from "./parts";
import { cn } from "./utils";

type DemoTab = "follow" | "radar" | "heat" | "test";
type VideoMode = "follow" | "split" | "tracked" | "raw";
type HeatTarget = "AB" | "B" | "A" | number;
type RadarFilter = "all" | "A" | "B";

interface DemoPlayer {
  track_id: number;
  name: string;
  team: "A" | "B" | "autres" | "hors" | "inconnu";
  seconds: number;
  distance_m: number | null;
  top_speed_kmh: number | null;
  heatmap?: number[][] | null;
}

interface DemoPayload {
  meta: { fps: number; step_fps: number; width: number; height: number; length_m: number; width_m: number };
  quality: {
    calibrated_rate: number;
    tracks_in_match: number;
    indicative: boolean;
    confidence: number;
    ball_visibility?: number;
  };
  teams: Record<string, { team: string; confidence: number }>;
  team_stats: Record<
    string,
    {
      distance_m: number | null;
      possession?: number | null;
      passes?: number;
      passes_failed?: number;
      shots?: number;
      goals?: number;
      heatmap?: number[][] | null;
    }
  >;
  players: DemoPlayer[];
  events?: Array<{ t_ms: number; type: string; side: string | null }>;
  template_local: number[][];
  timeline: TimelineRow[];
}

const DEMO = rawDemoJson as unknown as DemoPayload;

const TEAM_LABELS = {
  fr: { A: "Équipe A", B: "Équipe B", autres: "Arbitres (ARB · ADT)", hors: "Hors terrain", inconnu: "Non classé" },
  en: { A: "Team A", B: "Team B", autres: "Referees (REF · AR)", hors: "Off pitch", inconnu: "Unassigned" },
} as const;

const COPY = {
  fr: {
    eyebrow: "Démonstration sur un vrai match",
    title: "Données réelles extraites par SUNU MATCH.",
    intro:
      "Aucun chiffre inventé : ces 35 secondes sont passées dans le même moteur que tes matchs. Un seul téléphone ou une caméra suffit pour la vidéo, la caméra TV et la vue 2D.",
    tabs: [
      { id: "follow" as DemoTab, label: "Follow-Cam & Avant/Après", icon: Video },
      { id: "radar" as DemoTab, label: "Radar 2D synchronisé", icon: Compass },
      { id: "heat" as DemoTab, label: "Vitesses & Heatmap réelles", icon: Flame },
      { id: "test" as DemoTab, label: "Tester sur 5 min max", icon: Upload },
    ],
    play: "Lire l’extrait",
    pause: "Pause",
    modeFollow: "Follow-Cam 16:9",
    modeSplit: "Comparer Brut / IA",
    modeTracked: "Plan large IA",
    modeRaw: "Plan large brut",
    splitLabel: "Curseur Brut / Suivi IA",
    badgeCal: "Terrain repéré à 100 %",
    credit: "Vidéo de démonstration : SoccerTrack v2, licence CC BY 4.0.",
    stillOnly: "Aperçu image",
    oneVsTwoTitle: "1 téléphone ou 2 téléphones",
    onePhone: "1 téléphone · Plan fixe, caméra TV qui suit le ballon, vue 2D, temps forts 9:16 et suivi des actions dans le champ visible.",
    twoPhones: "2 téléphones (alpha) · Chaque moitié du terrain filmée de près, puis réunies en une seule vue : joueurs lointains et ballon mieux vus. Calage automatique.",
    radarLead: "Projection métrique réelle synchronisée à 60 FPS avec trajectoire du ballon.",
    heatLead: "Carte thermique réelle et vitesses lissées sur 0,6 s.",
    selectHeat: "Afficher la zone :",
    teamAll: "A + B (les deux)",
    teamA: "Équipe A",
    teamB: "Équipe B",
    tableHeaders: ["Piste", "Rôle / Équipe", "Temps suivi", "Vitesse max", "Distance"],
    testTitle: "Teste SUNU MATCH sur ton propre extrait (5 min max)",
    testIntro:
      "Sélectionne une vidéo jusqu’à 5 minutes (300 s) depuis ton téléphone ou ton PC : upload direct haute vitesse sur Cloudflare R2 et analyse GPU RunPod dans ton espace alpha.",
    testDrop: "Choisir un extrait vidéo (MP4 / MOV / WebM · ≤ 5 min · R2 sans limite 50 Mo)",
    testReady: "Extrait prêt pour l’upload Cloudflare R2 et l’analyse GPU (5 min max)",
    testTooLong: "Cet extrait dépasse 5 minutes (300 s). Coupe un passage d’au plus 5 minutes pour le test rapide.",
    testError: "Impossible de lire les métadonnées vidéo de ce fichier.",
    testCta: "Ouvrir l’espace d’analyse",
    testLoginCta: "Créer un match (5 min max)",
  },
  en: {
    eyebrow: "Demo on a real match",
    title: "Real data computed by SUNU MATCH.",
    intro:
      "No made-up numbers: these 35 seconds ran through the same engine as your matches. One phone or camera is enough for the video, the TV camera and the 2D view.",
    tabs: [
      { id: "follow" as DemoTab, label: "Follow-Cam & Split", icon: Video },
      { id: "radar" as DemoTab, label: "Synced 2D Radar", icon: Compass },
      { id: "heat" as DemoTab, label: "Real Speeds & Heatmap", icon: Flame },
      { id: "test" as DemoTab, label: "Test 5-min clip", icon: Upload },
    ],
    play: "Play clip",
    pause: "Pause",
    modeFollow: "16:9 Follow-Cam",
    modeSplit: "Raw / AI Split",
    modeTracked: "Wide AI",
    modeRaw: "Wide Raw",
    splitLabel: "Raw / AI Split",
    badgeCal: "Pitch mapped at 100%",
    credit: "Demo video: SoccerTrack v2, CC BY 4.0 licence.",
    stillOnly: "Still preview",
    oneVsTwoTitle: "1 phone or 2 phones",
    onePhone: "1 phone · Fixed wide angle, TV camera following the ball, 2D view, 9:16 highlights and action tracking in frame.",
    twoPhones: "2 phones (alpha) · Each half of the pitch filmed up close, then combined into a single view: far players and the ball seen better. Automatic alignment.",
    radarLead: "Real metric pitch projection synchronized at 60 FPS with live ball trail.",
    heatLead: "Real density heatmap and 0.6s-smoothed top speeds.",
    selectHeat: "Heatmap layer:",
    teamAll: "A + B (Both)",
    teamA: "Team A",
    teamB: "Team B",
    tableHeaders: ["Track", "Team / Role", "Tracked", "Top speed", "Distance"],
    testTitle: "Test SUNU MATCH on your own clip (5 min max)",
    testIntro:
      "Pick a clip up to 5 minutes (300s) from your phone or PC: fast direct upload to Cloudflare R2 and GPU processing on RunPod.",
    testDrop: "Choose a video clip (MP4 / MOV / WebM · ≤ 5 min · Cloudflare R2)",
    testReady: "Clip ready for Cloudflare R2 upload & RunPod processing",
    testTooLong: "This clip is longer than 5 minutes (300s). Trim it to 5 minutes max for the quick test.",
    testError: "Could not read video duration from this file.",
    testCta: "Open analysis workspace",
    testLoginCta: "Create match (5 min max)",
  },
} as const;

function interpolateDemoRow(timeline: TimelineRow[], timeMs: number): { row: TimelineRow | undefined; trail: [number, number][] } {
  const idx = frameAt(timeline, timeMs);
  if (idx < 0) return { row: timeline[1] ?? timeline[0], trail: [] };
  const r0 = timeline[idx];
  const r1 = timeline[idx + 1];
  const trail: [number, number][] = [];
  for (let i = Math.max(0, idx - 6); i <= idx; i++) {
    if (timeline[i]?.om) trail.push(timeline[i].om as [number, number]);
  }
  if (!r1 || r1.t <= r0.t || r1.t - r0.t > 1200) {
    return { row: r0, trail };
  }
  const alpha = Math.max(0, Math.min(1, (timeMs - r0.t) / (r1.t - r0.t)));
  const p: Record<string, [number, number]> = {};
  for (const [tid, pos0] of Object.entries(r0.p ?? {})) {
    const pos1 = r1.p?.[tid];
    p[tid] = pos1
      ? [pos0[0] + (pos1[0] - pos0[0]) * alpha, pos0[1] + (pos1[1] - pos0[1]) * alpha]
      : pos0;
  }
  let om: [number, number] | undefined = r0.om;
  if (r0.om && r1.om) {
    om = [r0.om[0] + (r1.om[0] - r0.om[0]) * alpha, r0.om[1] + (r1.om[1] - r0.om[1]) * alpha];
  } else if (!om) {
    // Garde la dernière position connue du ballon sur une courte occlusion (< 800 ms)
    for (let j = idx - 1; j >= Math.max(0, idx - 3); j--) {
      if (timeline[j]?.om && r0.t - timeline[j].t <= 800) {
        om = timeline[j].om;
        break;
      }
    }
  }
  if (om) trail.push(om);
  return { row: { ...r0, p, om }, trail };
}

function drawDemoRadar(
  canvas: HTMLCanvasElement,
  row: TimelineRow | undefined,
  teamFilter: RadarFilter,
  ballTrail: [number, number][] = [],
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const tf = drawPitch2D(
    ctx,
    {
      meta: {
        fps: DEMO.meta.fps,
        width: DEMO.meta.width,
        height: DEMO.meta.height,
        length_m: DEMO.meta.length_m,
        width_m: DEMO.meta.width_m,
      },
      template_local: DEMO.template_local,
    },
    canvas.width,
    canvas.height,
  );
  if (!tf || !row) return;

  if (ballTrail.length > 1) {
    for (let i = 0; i < ballTrail.length - 1; i++) {
      const [x0, y0] = ballTrail[i];
      const [x1, y1] = ballTrail[i + 1];
      ctx.beginPath();
      ctx.moveTo(tf.tx(Math.max(0, Math.min(DEMO.meta.length_m, x0))), tf.ty(Math.max(0, Math.min(DEMO.meta.width_m, y0))));
      ctx.lineTo(tf.tx(Math.max(0, Math.min(DEMO.meta.length_m, x1))), tf.ty(Math.max(0, Math.min(DEMO.meta.width_m, y1))));
      ctx.strokeStyle = `rgba(249, 115, 22, ${(((i + 1) / ballTrail.length) * 0.7).toFixed(2)})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }

  const points = row.p ?? {};
  for (const [trackId, [x, y]] of Object.entries(points)) {
    if (x < -4 || x > DEMO.meta.length_m + 4 || y < -4 || y > DEMO.meta.width_m + 4) continue;
    const team = DEMO.teams[trackId]?.team ?? "inconnu";
    if (team === "hors") continue;
    if (teamFilter !== "all" && team !== teamFilter) continue;
    const cx = Math.max(0, Math.min(DEMO.meta.length_m, x));
    const cy = Math.max(0, Math.min(DEMO.meta.width_m, y));
    ctx.beginPath();
    ctx.arc(tf.tx(cx), tf.ty(cy), 5.5, 0, Math.PI * 2);
    ctx.fillStyle = teamColor(team);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#08140d";
    ctx.stroke();
  }

  if (row.om && row.om.length >= 2) {
    const [bx, by] = row.om;
    if (bx >= -4 && bx <= DEMO.meta.length_m + 4 && by >= -4 && by <= DEMO.meta.width_m + 4) {
      const cx = Math.max(0, Math.min(DEMO.meta.length_m, bx));
      const cy = Math.max(0, Math.min(DEMO.meta.width_m, by));
      ctx.beginPath();
      ctx.arc(tf.tx(cx), tf.ty(cy), 5.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#f97316";
      ctx.stroke();
    }
  }
}

export function RealMatch() {
  const { lang } = useI18n();
  const c = COPY[lang];
  const teamLabels = TEAM_LABELS[lang];

  const [tab, setTab] = useState<DemoTab>("follow");
  const [videoMode, setVideoMode] = useState<VideoMode>("follow");
  const [split, setSplit] = useState(55);
  const [playing, setPlaying] = useState(false);
  const [timeMs, setTimeMs] = useState(2000);
  // Vidéo absente (fichier non publié) : on montre l'image fixe sans bouton « Lire » mort.
  const [videoMissing, setVideoMissing] = useState(false);
  const markMissing = () => setVideoMissing(true);
  const [heatTarget, setHeatTarget] = useState<HeatTarget>("AB");
  const [radarFilter, setRadarFilter] = useState<RadarFilter>("all");

  const [testFile, setTestFile] = useState<{
    name: string;
    durationSec: number | null;
    loading: boolean;
    url: string;
    error: string | null;
  } | null>(null);
  const testUrlRef = useRef<string | null>(null);

  const primaryVideoRef = useRef<HTMLVideoElement>(null);
  const splitRawRef = useRef<HTMLVideoElement>(null);
  const splitTrackedRef = useRef<HTMLVideoElement>(null);
  const radarVideoRef = useRef<HTMLVideoElement>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement>(null);
  const heatCanvasRef = useRef<HTMLCanvasElement>(null);

  const durationMs = DEMO.timeline.length ? DEMO.timeline[DEMO.timeline.length - 1].t : 34800;

  const { row: activeRow, trail: ballTrail } = useMemo(
    () => interpolateDemoRow(DEMO.timeline, timeMs),
    [timeMs],
  );

  const teamTopSpeed = useMemo(() => {
    const maxFor = (side: "A" | "B") =>
      DEMO.players
        .filter((p) => p.team === side && p.top_speed_kmh !== null)
        .reduce((mx, p) => Math.max(mx, p.top_speed_kmh ?? 0), 0);
    return { A: maxFor("A"), B: maxFor("B") };
  }, []);

  const sortedPlayers = useMemo(
    () =>
      [...DEMO.players]
        .filter((p) => p.team !== "hors")
        .sort((a, b) => (b.distance_m ?? 0) - (a.distance_m ?? 0))
        .slice(0, 8),
    [],
  );

  // Synchronise le radar 2D sur la vidéo si en lecture, ou boucle doucement sur la timeline réelle.
  useEffect(() => {
    if (tab !== "radar") return;
    let raf = 0;
    let lastTick = performance.now();
    const tick = (now: number) => {
      const vid = radarVideoRef.current;
      if (vid && !vid.paused && vid.duration > 0) {
        setTimeMs(Math.round(vid.currentTime * 1000));
      } else if (playing) {
        const dt = now - lastTick;
        setTimeMs((prev) => (prev + dt) % Math.max(1000, durationMs));
      }
      lastTick = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tab, playing, durationMs]);

  useEffect(() => {
    if (tab === "radar" && radarCanvasRef.current) {
      drawDemoRadar(radarCanvasRef.current, activeRow, radarFilter, ballTrail);
    }
  }, [tab, activeRow, radarFilter, ballTrail]);

  useEffect(() => {
    if (tab !== "heat" || !heatCanvasRef.current) return;
    const canvas = heatCanvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawPitch2D(
      ctx,
      {
        meta: {
          fps: DEMO.meta.fps,
          width: DEMO.meta.width,
          height: DEMO.meta.height,
          length_m: DEMO.meta.length_m,
          width_m: DEMO.meta.width_m,
        },
        template_local: DEMO.template_local,
      },
      canvas.width,
      canvas.height,
    );
    if (heatTarget === "AB") {
      drawHeat(ctx, DEMO.team_stats.A?.heatmap, canvas.width, canvas.height, teamColor("A"), true);
      drawHeat(ctx, DEMO.team_stats.B?.heatmap, canvas.width, canvas.height, teamColor("B"), true);
    } else {
      const grid =
        typeof heatTarget === "number"
          ? DEMO.players.find((p) => p.track_id === heatTarget)?.heatmap
          : DEMO.team_stats[heatTarget]?.heatmap;
      drawHeat(ctx, grid, canvas.width, canvas.height, teamColor(typeof heatTarget === "string" ? heatTarget : "B"));
    }
  }, [tab, heatTarget]);

  useEffect(() => {
    return () => {
      if (testUrlRef.current) URL.revokeObjectURL(testUrlRef.current);
    };
  }, []);

  const togglePlay = () => {
    const next = !playing;
    setPlaying(next);
    const refs = [primaryVideoRef.current, splitRawRef.current, splitTrackedRef.current, radarVideoRef.current];
    for (const v of refs) {
      if (!v) continue;
      if (next) void v.play().catch(() => undefined);
      else v.pause();
    }
  };

  const handleClipPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (testUrlRef.current) URL.revokeObjectURL(testUrlRef.current);
    const url = URL.createObjectURL(file);
    testUrlRef.current = url;
    // Affiche immédiatement le fichier choisi avant la lecture des métadonnées.
    setTestFile({ name: file.name, durationSec: null, loading: true, url, error: null });
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      const sec = Math.round(probe.duration);
      setTestFile({
        name: file.name,
        durationSec: Number.isFinite(sec) ? sec : null,
        loading: false,
        url,
        error: sec > 300 ? c.testTooLong : null,
      });
    };
    probe.onerror = () => {
      setTestFile({ name: file.name, durationSec: null, loading: false, url, error: c.testError });
    };
    probe.src = url;
  };

  const singleAsset =
    videoMode === "follow"
      ? LANDING_MEDIA["demo-follow"]
      : videoMode === "raw"
        ? LANDING_MEDIA["demo-raw"]
        : LANDING_MEDIA["demo-tracked"];

  return (
    <section id="demo-interactive" aria-labelledby="real-title" className="bg-surface py-16 lg:py-24">
      <div className="shell">
        <SectionHeading id="real-title" eyebrow={c.eyebrow} title={c.title} intro={c.intro} />
        {/* Attribution exigée par la licence de la vidéo de démonstration. */}
        <p className="mt-2 text-sm text-muted-foreground">{c.credit}</p>

        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="panel-card flex items-start gap-3.5 rounded-2xl p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Smartphone className="size-5" aria-hidden />
            </span>
            <div>
              <h3 className="text-sm font-bold text-foreground">{lang === "fr" ? "1 téléphone" : "1 phone"}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{c.onePhone}</p>
            </div>
          </div>
          <div className="panel-card flex items-start gap-3.5 rounded-2xl border-primary/30 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-gold">
              <Users className="size-5" aria-hidden />
            </span>
            <div>
              <h3 className="text-sm font-bold text-foreground">{lang === "fr" ? "2 téléphones · une seule vue" : "2 phones · one single view"}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{c.twoPhones}</p>
            </div>
          </div>
        </div>

        <div className="stage-dark mt-6 overflow-hidden rounded-3xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
            <div role="tablist" aria-label={c.title} className="flex flex-wrap gap-1.5">
              {c.tabs.map(({ id, label, icon: Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => setTab(id)}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-2 rounded-full px-3.5 text-xs font-semibold transition-colors sm:text-sm",
                      active ? "bg-primary text-white" : "bg-white/5 text-white/75 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                    {label}
                  </button>
                );
              })}
            </div>
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              {c.badgeCal}
            </span>
          </div>

          {tab === "follow" && (
            <div className="p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {videoMissing ? (
                    <span className="inline-flex min-h-9 items-center rounded-full border border-white/20 px-4 text-xs font-semibold text-white/80">
                      {c.stillOnly}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-white"
                    >
                      {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
                      {playing ? c.pause : c.play}
                    </button>
                  )}
                  {(
                    [
                      ["follow", c.modeFollow],
                      ["split", c.modeSplit],
                      ["tracked", c.modeTracked],
                      ["raw", c.modeRaw],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={videoMode === mode}
                      onClick={() => setVideoMode(mode)}
                      className={cn(
                        "inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold transition-colors",
                        videoMode === mode
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                          : "border-white/15 bg-white/5 text-white/75 hover:text-white",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {videoMode === "split" && (
                  <label className="flex items-center gap-3 text-xs text-white/80">
                    <span>{c.splitLabel}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={split}
                      onChange={(e) => setSplit(Number(e.target.value))}
                      className="w-28 accent-emerald-500 sm:w-40"
                    />
                  </label>
                )}
              </div>

              {videoMode === "split" ? (
                <div className="relative aspect-[3.8/1] overflow-hidden rounded-2xl border border-white/15 bg-slate-950">
                  <video
                    ref={splitRawRef}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    poster={LANDING_MEDIA["demo-raw"].img}
                    className="absolute inset-0 size-full object-contain"
                  >
                    {LANDING_MEDIA["demo-raw"].mp4 ? (
                      <source onError={markMissing} src={LANDING_MEDIA["demo-raw"].mp4} type="video/mp4" />
                    ) : null}
                  </video>
                  <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${100 - split}%)` }}>
                    <video
                      ref={splitTrackedRef}
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      poster={LANDING_MEDIA["demo-tracked"].img}
                      className="absolute inset-0 size-full object-contain"
                    >
                      {LANDING_MEDIA["demo-tracked"].mp4 ? (
                        <source onError={markMissing} src={LANDING_MEDIA["demo-tracked"].mp4} type="video/mp4" />
                      ) : null}
                    </video>
                  </div>
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-400"
                    style={{ left: `${100 - split}%` }}
                    aria-hidden
                  />
                  <span className="absolute left-3 top-3 rounded-full bg-black/75 px-3 py-1 text-xs font-semibold text-white">
                    {c.modeRaw}
                  </span>
                  <span className="absolute right-3 top-3 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white">
                    {c.modeTracked}
                  </span>
                </div>
              ) : (
                <div
                  className={cn(
                    "relative overflow-hidden rounded-2xl border border-white/15 bg-slate-950",
                    videoMode === "follow" ? "aspect-video" : "aspect-[3.8/1]",
                  )}
                >
                  <video
                    key={videoMode}
                    ref={primaryVideoRef}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    poster={singleAsset.img}
                    // Le redressement panoramique laisse des coins noirs à droite : léger zoom ancré à gauche pour les masquer.
                    className={cn("size-full", videoMode === "follow" ? "origin-left scale-[1.18] object-cover" : "object-contain")}
                  >
                    {singleAsset.mp4 ? <source onError={markMissing} src={singleAsset.mp4} type="video/mp4" /> : null}
                  </video>
                </div>
              )}
            </div>
          )}

          {tab === "radar" && (
            <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:p-8">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-white"
                  >
                    {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
                    {playing ? c.pause : c.play}
                  </button>
                  <span className="font-mono text-xs tabular-nums text-white/70">
                    {(timeMs / 1000).toFixed(1)} s / {(durationMs / 1000).toFixed(1)} s
                  </span>
                </div>
                <div className="overflow-hidden rounded-2xl border border-white/15 bg-black aspect-video">
                  <video
                    ref={radarVideoRef}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    poster={LANDING_MEDIA["demo-follow"].img}
                    onTimeUpdate={(e) => setTimeMs(Math.round(e.currentTarget.currentTime * 1000))}
                    className="size-full object-cover"
                  >
                    {LANDING_MEDIA["demo-follow"].mp4 ? (
                      <source onError={markMissing} src={LANDING_MEDIA["demo-follow"].mp4} type="video/mp4" />
                    ) : null}
                  </video>
                </div>
                <input
                  aria-label="Position temporelle du radar 2D"
                  type="range"
                  min={0}
                  max={durationMs}
                  step={200}
                  value={timeMs}
                  onChange={(e) => {
                    const ms = Number(e.target.value);
                    setTimeMs(ms);
                    if (radarVideoRef.current) radarVideoRef.current.currentTime = ms / 1000;
                  }}
                  className="w-full accent-emerald-500"
                />
                <p className="text-xs text-white/70">{c.radarLead}</p>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["all", c.teamAll],
                        ["A", c.teamA],
                        ["B", c.teamB],
                      ] as const
                    ).map(([flt, lbl]) => (
                      <button
                        key={flt}
                        type="button"
                        onClick={() => setRadarFilter(flt)}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-semibold",
                          radarFilter === flt ? "bg-primary text-white" : "bg-white/10 text-white/75",
                        )}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#14532d]">
                  <canvas
                    ref={radarCanvasRef}
                    width={630}
                    height={408}
                    aria-label="Radar 2D réel synchronisé"
                    className="aspect-[105/68] w-full"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-white/80">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-[#22c55e]" /> {teamLabels.A}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-[#3b82f6]" /> {teamLabels.B}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-[#facc15]" /> {teamLabels.autres}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full border-2 border-[#f97316] bg-white" /> Ballon
                  </span>
                  <span className="ml-auto font-semibold text-emerald-300">
                    {DEMO.quality.tracks_in_match} pistes détectées
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs">
                  <div>
                    <p className="text-white/55">Possession (extrait)</p>
                    <p className="mt-0.5 font-bold tabular-nums text-white">
                      {DEMO.team_stats.A?.possession != null ? `${DEMO.team_stats.A.possession}%` : "—"} ·{" "}
                      {DEMO.team_stats.B?.possession != null ? `${DEMO.team_stats.B.possession}%` : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-white/55">Distance cumulée</p>
                    <p className="mt-0.5 font-bold tabular-nums text-white">
                      {DEMO.team_stats.A?.distance_m != null ? `${Math.round(DEMO.team_stats.A.distance_m)} m` : "—"} /{" "}
                      {DEMO.team_stats.B?.distance_m != null ? `${Math.round(DEMO.team_stats.B.distance_m)} m` : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-white/55">Vitesse pointe</p>
                    <p className="mt-0.5 font-bold tabular-nums text-emerald-300">
                      {teamTopSpeed.A.toFixed(1)} · {teamTopSpeed.B.toFixed(1)} km/h
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "heat" && (
            <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:p-8">
              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/5">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-white/10 text-[11px] uppercase text-white/60">
                    <tr>
                      {c.tableHeaders.map((h) => (
                        <th key={h} className="p-3">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPlayers.map((p) => {
                      const active = heatTarget === p.track_id;
                      return (
                        <tr
                          key={p.track_id}
                          onClick={() => setHeatTarget(p.track_id)}
                          className={cn(
                            "cursor-pointer border-b border-white/5 transition-colors last:border-0 hover:bg-white/10",
                            active && "bg-emerald-500/15",
                          )}
                        >
                          <td className="p-3 font-semibold">{p.name}</td>
                          <td className="p-3">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="size-2 rounded-full" style={{ backgroundColor: teamColor(p.team) }} />
                              {teamLabels[p.team] ?? p.team}
                            </span>
                          </td>
                          <td className="p-3 tabular-nums text-white/75">{p.seconds.toFixed(1)} s</td>
                          <td className="p-3 font-bold tabular-nums text-emerald-400">
                            {p.top_speed_kmh !== null ? `${p.top_speed_kmh.toFixed(1)} km/h` : "—"}
                          </td>
                          <td className="p-3 tabular-nums">
                            {p.distance_m !== null ? `${p.distance_m.toFixed(1)} m` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white/80">{c.selectHeat}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["AB", c.teamAll],
                        ["B", c.teamB],
                        ["A", c.teamA],
                      ] as const
                    ).map(([side, lbl]) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setHeatTarget(side)}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-semibold",
                          heatTarget === side ? "bg-primary text-white" : "bg-white/10 text-white/75",
                        )}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <canvas
                  ref={heatCanvasRef}
                  width={525}
                  height={340}
                  aria-label="Heatmap thermique réelle"
                  className="aspect-[105/68] w-full rounded-xl"
                />
                <p className="text-xs text-white/65">{c.heatLead}</p>
              </div>
            </div>
          )}

          {tab === "test" && (
            <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:p-8">
              <div className="space-y-4">
                <h3 className="text-xl font-extrabold text-white">{c.testTitle}</h3>
                <p className="text-sm leading-relaxed text-white/75">{c.testIntro}</p>

                <label className="flex cursor-pointer items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-white/25 bg-white/5 px-5 py-7 text-center transition-colors hover:border-primary">
                  <FileVideo className="size-6 shrink-0 text-primary" aria-hidden />
                  <span className="text-sm font-semibold text-white">{c.testDrop}</span>
                  <input type="file" accept="video/*" onChange={handleClipPick} className="sr-only" />
                </label>

                {testFile && (
                  <div role="status" className="rounded-xl border border-white/15 bg-black/40 p-4 text-xs">
                    <p className="font-semibold text-white">
                      {testFile.name}{" "}
                      {testFile.durationSec !== null ? `· ${testFile.durationSec} s` : ""}
                    </p>
                    {testFile.loading ? (
                      <p className="mt-1 font-medium text-sky-300">Lecture des propriétés vidéo…</p>
                    ) : testFile.error ? (
                      <p className="mt-1 font-medium text-amber-300">{testFile.error}</p>
                    ) : (
                      <p className="mt-1 font-medium text-emerald-400">{c.testReady}</p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-3 pt-1">
                  <Link
                    to="/match/nouveau?demo=5m"
                    className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white hover:bg-primary/90"
                  >
                    {c.testLoginCta}
                    <ArrowRight className="size-4" aria-hidden />
                  </Link>
                  <Link
                    to="/login"
                    className="inline-flex min-h-10 items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white hover:bg-white/10"
                  >
                    {c.testCta}
                  </Link>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-white/15 bg-black aspect-video flex items-center justify-center">
                {testFile?.url ? (
                  <video src={testFile.url} controls playsInline className="size-full object-contain" />
                ) : (
                  <img
                    src={LANDING_MEDIA["demo-tracked"].img}
                    alt="Aperçu de détection sur extrait court"
                    className="size-full object-cover opacity-85"
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
