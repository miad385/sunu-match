import { Activity, Camera, Compass, Crosshair, Pause, Play, Smartphone, Video } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useI18n } from "./i18n";
import { SectionHeading } from "./parts";
import { cn } from "./utils";

type DemoTab = "follow" | "radar" | "speed" | "shots";

const DEMO_COPY = {
  fr: {
    eyebrow: "Démonstrateur interactif · Vidéo réelle SN Boys",
    title: "Tout ce qu’une caméra pro produit, depuis votre téléphone.",
    intro:
      "Bascule entre les vues réelles d’analyse : glisse entre vidéo brute et suivi IA, explore le radar 2D synchronisé, les vitesses en km/h, la carte des tirs et les passes.",
    tabs: [
      { id: "follow" as DemoTab, label: "Follow-Cam & Avant/Après", icon: Video },
      { id: "radar" as DemoTab, label: "Radar 2D Tactique", icon: Compass },
      { id: "speed" as DemoTab, label: "Vitesses & Physique", icon: Activity },
      { id: "shots" as DemoTab, label: "Tirs, Passes & Clips 9:16", icon: Crosshair },
    ],
    raw: "Vidéo brute",
    tracked: "Suivi & Follow-Cam SUNU",
    sliderLabel: "Comparer vidéo brute et suivi IA",
    followCam: "Simulation Follow-Cam 16:9",
    followHint: "Recadrage fluide centré sur le ballon depuis un plan fixe large",
    indicativeNote: "Aperçu démonstration basé sur le moteur RF-DETR + ByteTrack + homographie.",
    speedRows: [
      { id: "#7", team: "SN Boys A", role: "Ailier", topSpeed: "31,4 km/h", sprints: 14, dist: "8,4 km" },
      { id: "#10", team: "SN Boys A", role: "Meneur", topSpeed: "29,1 km/h", sprints: 11, dist: "9,2 km" },
      { id: "#9", team: "Dakar Sud", role: "Attaquant", topSpeed: "30,6 km/h", sprints: 13, dist: "8,1 km" },
      { id: "#4", team: "SN Boys A", role: "Défenseur", topSpeed: "27,8 km/h", sprints: 7, dist: "7,6 km" },
    ],
    shotCards: [
      { min: "14'", player: "#7 SN Boys A", dist: "18,4 m", speed: "~86 km/h", status: "Cadré · But", xg: "0,34 xG" },
      { min: "38'", player: "#9 Dakar Sud", dist: "14,2 m", speed: "~79 km/h", status: "Arrêt gardien", xg: "0,28 xG" },
      { min: "67'", player: "#10 SN Boys A", dist: "21,5 m", speed: "~91 km/h", status: "Hors cadre", xg: "0,09 xG" },
    ],
  },
  en: {
    eyebrow: "Interactive demo · Real SN Boys footage",
    title: "Everything a pro camera produces, straight from your phone.",
    intro:
      "Switch across live analysis views: drag between raw video and AI tracking, inspect the synced 2D radar, player sprint speeds (km/h), shot map and pass network.",
    tabs: [
      { id: "follow" as DemoTab, label: "Follow-Cam & Split", icon: Video },
      { id: "radar" as DemoTab, label: "2D Tactical Radar", icon: Compass },
      { id: "speed" as DemoTab, label: "Speed & Physical", icon: Activity },
      { id: "shots" as DemoTab, label: "Shots, Passes & 9:16", icon: Crosshair },
    ],
    raw: "Raw footage",
    tracked: "SUNU AI Tracking",
    sliderLabel: "Compare raw footage and AI tracking",
    followCam: "16:9 Follow-Cam crop",
    followHint: "Smooth virtual pan & zoom anchored to ball trajectory",
    indicativeNote: "Demo preview powered by RF-DETR + ByteTrack + pitch homography.",
    speedRows: [
      { id: "#7", team: "SN Boys A", role: "Winger", topSpeed: "31.4 km/h", sprints: 14, dist: "8.4 km" },
      { id: "#10", team: "SN Boys A", role: "Playmaker", topSpeed: "29.1 km/h", sprints: 11, dist: "9.2 km" },
      { id: "#9", team: "Dakar Sud", role: "Striker", topSpeed: "30.6 km/h", sprints: 13, dist: "8.1 km" },
      { id: "#4", team: "SN Boys A", role: "Defender", topSpeed: "27.8 km/h", sprints: 7, dist: "7.6 km" },
    ],
    shotCards: [
      { min: "14'", player: "#7 SN Boys A", dist: "18.4 m", speed: "~86 km/h", status: "Goal", xg: "0.34 xG" },
      { min: "38'", player: "#9 Dakar Sud", dist: "14.2 m", speed: "~79 km/h", status: "Saved", xg: "0.28 xG" },
      { min: "67'", player: "#10 SN Boys A", dist: "21.5 m", speed: "~91 km/h", status: "Wide", xg: "0.09 xG" },
    ],
  },
};

function Radar2DPanel({ phase }: { phase: number }) {
  const playersA = useMemo(
    () => [
      [14, 50],
      [30 + Math.sin(phase) * 4, 24],
      [32 + Math.sin(phase) * 5, 50],
      [28 + Math.cos(phase) * 4, 76],
      [48 + Math.sin(phase * 1.3) * 8, 34],
      [54 + Math.cos(phase) * 9, 58],
      [68 + Math.sin(phase * 1.1) * 9, 28],
      [74 + Math.sin(phase * 0.9) * 10, 62],
    ],
    [phase],
  );
  const playersB = useMemo(
    () => [
      [88, 50],
      [72 + Math.cos(phase) * 5, 22],
      [70 + Math.sin(phase) * 4, 50],
      [73 + Math.cos(phase) * 5, 78],
      [58 + Math.cos(phase * 1.2) * 7, 30],
      [52 + Math.sin(phase) * 8, 66],
      [39 + Math.cos(phase) * 7, 40],
      [36 + Math.sin(phase) * 6, 70],
    ],
    [phase],
  );
  const bx = 56 + Math.sin(phase * 1.4) * 18;
  const by = 48 + Math.cos(phase * 1.1) * 16;

  return (
    <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:p-8">
      <div className="relative aspect-[105/68] overflow-hidden rounded-2xl border border-white/15 bg-[#0f3d21]">
        <svg viewBox="0 0 105 68" className="size-full" aria-label="Radar 2D tactique">
          <g fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.45">
            <rect x="2" y="2" width="101" height="64" />
            <line x1="52.5" y1="2" x2="52.5" y2="66" />
            <circle cx="52.5" cy="34" r="9.15" />
            <rect x="2" y="13.84" width="16.5" height="40.32" />
            <rect x="86.5" y="13.84" width="16.5" height="40.32" />
            <rect x="2" y="24.84" width="5.5" height="18.32" />
            <rect x="97.5" y="24.84" width="5.5" height="18.32" />
          </g>
          {playersA.map(([x, y], i) => (
            <circle key={`a-${i}`} cx={x} cy={y} r="1.9" fill="#10b981" stroke="#052e16" strokeWidth="0.4" />
          ))}
          {playersB.map(([x, y], i) => (
            <circle key={`b-${i}`} cx={x} cy={y} r="1.9" fill="#f59e0b" stroke="#451a03" strokeWidth="0.4" />
          ))}
          <circle cx={bx} cy={by} r="1.3" fill="#ffffff" stroke="#f97316" strokeWidth="0.55" />
        </svg>
      </div>
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/5 p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Télémétrie terrain · mètre réel</p>
          <div className="mt-4 space-y-3">
            <div>
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-emerald-400">SN Boys A · 57 %</span>
                <span className="text-amber-400">43 % · Dakar Sud</span>
              </div>
              <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-white/10">
                <div className="w-[57%] bg-emerald-500" />
                <div className="w-[43%] bg-amber-500" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
              <div className="rounded-xl bg-white/5 p-3">
                <span className="text-white/60">Passes réussies</span>
                <p className="mt-1 font-display text-xl font-bold tabular-nums">184 (81 %)</p>
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <span className="text-white/60">Hauteur de bloc</span>
                <p className="mt-1 font-display text-xl font-bold tabular-nums">44,2 m</p>
              </div>
            </div>
          </div>
        </div>
        <p className="text-xs text-white/65">
          Chaque point est projeté en mètres par homographie sur le gabarit exact du terrain (5c5 à 11c11).
        </p>
      </div>
    </div>
  );
}

export function RealMatch() {
  const { lang } = useI18n();
  const c = DEMO_COPY[lang];
  const [tab, setTab] = useState<DemoTab>("follow");
  const [split, setSplit] = useState(55);
  const [followZoom, setFollowZoom] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [phase, setPhase] = useState(0.6);
  const rawRef = useRef<HTMLVideoElement>(null);
  const trackedRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (tab !== "radar" && !playing) return;
    const id = window.setInterval(() => setPhase((p) => p + 0.14), 140);
    return () => window.clearInterval(id);
  }, [tab, playing]);

  const togglePlay = () => {
    const next = !playing;
    setPlaying(next);
    [rawRef.current, trackedRef.current].forEach((v) => {
      if (!v) return;
      if (next) void v.play().catch(() => undefined);
      else v.pause();
    });
  };

  return (
    <section id="demo-interactive" aria-labelledby="real-title" className="bg-surface py-16 lg:py-24">
      <div className="shell">
        <SectionHeading id="real-title" eyebrow={c.eyebrow} title={c.title} intro={c.intro} />

        <div className="stage-dark mt-10 overflow-hidden rounded-3xl border border-border">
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
          </div>

          {tab === "follow" && (
            <div className="p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-white"
                  >
                    {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
                    {playing ? "Pause" : "Lire l’extrait réel"}
                  </button>
                  <button
                    type="button"
                    aria-pressed={followZoom}
                    onClick={() => setFollowZoom((z) => !z)}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors",
                      followZoom ? "border-amber-400 bg-amber-500/20 text-amber-200" : "border-white/15 bg-white/5 text-white/80",
                    )}
                  >
                    <Camera className="size-3.5" aria-hidden />
                    {c.followCam}
                  </button>
                </div>
                <label className="flex items-center gap-3 text-xs text-white/80">
                  <span>{c.sliderLabel}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={split}
                    onChange={(e) => setSplit(Number(e.target.value))}
                    className="w-28 accent-emerald-500 sm:w-40"
                  />
                </label>
              </div>

              <div className="relative aspect-video overflow-hidden rounded-2xl border border-white/15 bg-black">
                <div
                  className={cn(
                    "absolute inset-0 transition-transform duration-500",
                    followZoom && "scale-[1.32] origin-[58%_52%]",
                  )}
                >
                  <video
                    ref={rawRef}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    poster="/media/real-raw.jpg"
                    className="absolute inset-0 size-full object-cover"
                  >
                    <source src="/media/real-raw.mp4" type="video/mp4" />
                  </video>
                  <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${100 - split}%)` }}>
                    <video
                      ref={trackedRef}
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      poster="/media/real-tracked.jpg"
                      className="absolute inset-0 size-full object-cover"
                    >
                      <source src="/media/real-tracked.mp4" type="video/mp4" />
                    </video>
                  </div>
                </div>
                <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-400" style={{ left: `${100 - split}%` }} aria-hidden />
                <span className="absolute left-3 top-3 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white">
                  {c.raw}
                </span>
                <span className="absolute right-3 top-3 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white">
                  {followZoom ? c.followCam : c.tracked}
                </span>
              </div>
              <p className="mt-3 text-xs text-white/65">{followZoom ? c.followHint : c.indicativeNote}</p>
            </div>
          )}

          {tab === "radar" && <Radar2DPanel phase={phase} />}

          {tab === "speed" && (
            <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:p-8">
              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/5">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-white/10 text-xs uppercase text-white/60">
                    <tr>
                      <th className="p-3.5">Joueur</th>
                      <th className="p-3.5">Vitesse max</th>
                      <th className="p-3.5">Sprints</th>
                      <th className="p-3.5">Distance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.speedRows.map((row) => (
                      <tr key={row.id} className="border-b border-white/5 last:border-0">
                        <td className="p-3.5 font-semibold">
                          {row.id} · <span className="text-white/75">{row.role}</span>
                        </td>
                        <td className="p-3.5 font-bold tabular-nums text-emerald-400">{row.topSpeed}</td>
                        <td className="p-3.5 tabular-nums">{row.sprints}</td>
                        <td className="p-3.5 tabular-nums">{row.dist}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">Zone d’influence (#7)</p>
                <svg viewBox="0 0 105 68" className="mt-3 aspect-[105/68] w-full rounded-xl bg-[#0f3d21]">
                  <rect x="2" y="2" width="101" height="64" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="0.5" />
                  <line x1="52.5" y1="2" x2="52.5" y2="66" stroke="rgba(255,255,255,0.4)" strokeWidth="0.5" />
                  <defs>
                    <radialGradient id="demo-heat">
                      <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.85" />
                      <stop offset="55%" stopColor="#10b981" stopOpacity="0.4" />
                      <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <circle cx="68" cy="18" r="14" fill="url(#demo-heat)" />
                  <circle cx="84" cy="24" r="11" fill="url(#demo-heat)" />
                  <circle cx="52" cy="22" r="10" fill="url(#demo-heat)" />
                </svg>
              </div>
            </div>
          )}

          {tab === "shots" && (
            <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:p-8">
              <div className="space-y-3">
                {c.shotCards.map((shot) => (
                  <div key={shot.min + shot.player} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <div>
                      <p className="text-sm font-bold">
                        {shot.min} · {shot.player}
                      </p>
                      <p className="text-xs text-white/70">
                        Distance {shot.dist} · Vitesse ballon estimée <span className="font-semibold text-amber-300">{shot.speed}</span>
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                        {shot.status}
                      </span>
                      <p className="mt-1 text-xs text-white/60">{shot.xg}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-5 text-center">
                <div className="relative aspect-[9/16] w-36 overflow-hidden rounded-2xl border-2 border-primary/70 bg-black shadow-lg">
                  <img src="/media/real-tracked.jpg" alt="Clip vertical 9:16 prêt pour WhatsApp" className="size-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/60 to-transparent p-2.5 text-left">
                    <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold text-white">BUT 14’</span>
                    <p className="mt-1 text-[11px] font-bold text-white">#7 · ~86 km/h</p>
                  </div>
                </div>
                <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-white/75">
                  <Smartphone className="size-3.5 text-primary" aria-hidden />
                  Export auto 9:16 (WhatsApp / TikTok) &amp; 16:9
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
