import { useEffect, useRef, type ReactNode } from "react";

import { useI18n } from "./i18n";
import { cn } from "./utils";

import { useReveal } from "./gsap";
import { useMotion } from "./motion";
import { SectionHeading, VersionBadge, type Version } from "./parts";
import { LANDING_MEDIA, type LandingMediaName } from "./media";

/** Boucle vidéo réelle (match SN Boys), lancée seulement quand elle est visible et si les animations sont actives. */
function Loop({ name, className, position = "center" }: { name: LandingMediaName; className?: string; position?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const { playing } = useMotion();
  const asset = LANDING_MEDIA[name];
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && playing) void v.play().catch(() => undefined);
        else v.pause();
      },
      { threshold: 0.25 },
    );
    io.observe(v);
    return () => io.disconnect();
  }, [playing]);
  return (
    <video
      ref={ref}
      muted
      loop
      playsInline
      preload="metadata"
      poster={asset.img}
      aria-hidden
      className={cn("absolute inset-0 size-full object-cover", className)}
      style={{ objectPosition: position }}
    >
      {asset.mp4 ? <source src={asset.mp4} type="video/mp4" /> : null}
    </video>
  );
}

function Still({ name, position = "center" }: { name: LandingMediaName; position?: string }) {
  return (
    <img
      src={LANDING_MEDIA[name].img}
      alt=""
      aria-hidden
      loading="lazy"
      width={960}
      height={540}
      className="absolute inset-0 size-full object-cover"
      style={{ objectPosition: position }}
    />
  );
}

function Shade() {
  return <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/15 to-transparent" />;
}

/** Petit terrain dessiné avec zones de présence. */
function PitchHeat() {
  return (
    <div className="absolute inset-0 bg-[#0f3d21]">
      <svg viewBox="0 0 300 190" className="absolute inset-0 size-full" aria-hidden>
        <g fill="none" stroke="currentColor" strokeWidth="1.2" className="text-foreground/40">
          <rect x="10" y="10" width="280" height="170" rx="2" />
          <path d="M150 10v170" />
          <circle cx="150" cy="95" r="24" />
          <rect x="10" y="55" width="34" height="80" />
          <rect x="256" y="55" width="34" height="80" />
        </g>
        {[
          [70, 60, 0],
          [110, 120, 0.6],
          [190, 80, 1.2],
          [230, 130, 1.8],
          [150, 95, 0.9],
        ].map(([cx, cy, d], i) => (
          <circle key={i} cx={cx} cy={cy} r="26" className="heat-breathe" style={{ animationDelay: `${d}s` }} fill="url(#heat)" />
        ))}
        <defs>
          <radialGradient id="heat">
            <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.85" />
            <stop offset="60%" stopColor="var(--primary)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </radialGradient>
        </defs>
      </svg>
    </div>
  );
}

function ReviewList() {
  const rows: [string, string, boolean][] = [
    ["03:12", "But — SN Boys A", true],
    ["11:40", "Faute", true],
    ["24:58", "Fin de période", false],
  ];
  return (
    <div className="absolute inset-x-4 bottom-4 space-y-1.5">
      {rows.map(([time, label, ok], i) => (
        <div key={time} className="flex items-center gap-2 rounded-lg bg-slate-950/85 px-3 py-1.5 text-xs text-white backdrop-blur" style={{ animationDelay: `${i * 0.6}s` }}>
          <span className="font-mono tabular-nums text-emerald-400">{time}</span>
          <span className="flex-1 truncate">{label}</span>
          <span className={cn("flex size-5 items-center justify-center rounded-full text-[10px] font-bold", ok ? "bg-primary text-white" : "border border-white/25 text-white/75")}>
            {ok ? "✓" : "?"}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Deux téléphones au même mât, chacun sa moitié : une seule vue du terrain. */
function TwoPhones() {
  return (
    <div className="absolute inset-0 bg-[#0f3d21]">
      <svg viewBox="0 0 300 190" className="absolute inset-0 size-full" aria-hidden>
        <g fill="none" stroke="currentColor" strokeWidth="1.2" className="text-foreground/40">
          <rect x="10" y="10" width="280" height="140" rx="2" />
          <path d="M150 10v140" />
          <circle cx="150" cy="80" r="20" />
        </g>
        <polygon points="150,176 12,12 156,12" fill="rgba(56,189,248,0.28)" />
        <polygon points="150,176 144,12 288,12" fill="rgba(245,158,11,0.28)" />
        <line x1="150" y1="150" x2="150" y2="176" stroke="white" strokeWidth="2" />
        <rect x="139" y="171" width="22" height="12" rx="3" fill="#0b111a" stroke="white" strokeWidth="1.2" />
      </svg>
      <div className="absolute bottom-3 left-3 flex gap-1.5 text-[10px] font-semibold">
        <span className="rounded-md bg-slate-950/85 px-2 py-1 text-white">Hauteur 4 m</span>
        <span className="rounded-md bg-slate-950/85 px-2 py-1 text-white">Recul 6,5 m</span>
        <span className="rounded-md bg-emerald-500 px-2 py-1 text-slate-950">Zone commune 18 %</span>
      </div>
    </div>
  );
}

/** Mini classement (illustration). */
function Standings() {
  const rows: [string, number, number][] = [["ASC Yakaar", 4, 10], ["Gorée FC", 4, 7], ["Medina", 4, 6], ["Fass", 4, 1]];
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-[260px] overflow-hidden rounded-xl border border-white/10 text-xs text-white">
        <div className="flex items-center justify-between bg-white/5 px-3 py-2 font-semibold"><span>Navétane · J5</span><span className="text-amber-400">Pts</span></div>
        {rows.map(([team, , pts], i) => (
          <div key={team} className="flex items-center gap-2 border-t border-white/10 px-3 py-1.5">
            <span className="w-3 tabular-nums text-white/50">{i + 1}</span>
            <span className="flex-1 truncate">{team}</span>
            <span className="font-bold tabular-nums">{pts}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Comparaison de deux joueurs en barres (illustration). */
function CompareBars() {
  const rows: [string, number, number][] = [["Buts", 40, 80], ["Passes", 83, 67], ["Km / 90", 91, 84]];
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-3 bg-slate-950 px-6">
      {rows.map(([k, a, b]) => (
        <div key={k} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[10px] text-white/70">
          <span className="flex h-2 justify-end overflow-hidden rounded-full bg-white/10"><span className="h-full rounded-full bg-sky-400" style={{ width: `${a}%` }} /></span>
          <span className="w-12 text-center">{k}</span>
          <span className="flex h-2 overflow-hidden rounded-full bg-white/10"><span className="h-full rounded-full bg-amber-400" style={{ width: `${b}%` }} /></span>
        </div>
      ))}
    </div>
  );
}

/** Carte joueur et contact accepté (illustration). */
function ScoutCard() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80">
      <div className="w-[230px] rounded-2xl border border-white/10 bg-slate-950/90 p-3 text-white backdrop-blur">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-full bg-emerald-500/20 text-sm font-bold text-emerald-300">8</span>
          <span className="min-w-0 flex-1"><span className="block text-xs font-semibold">Milieu · 21 ans</span><span className="block text-[10px] text-white/60">Dakar · profil ouvert</span></span>
          <span className="text-rose-400" aria-hidden>♥</span>
        </div>
        <div className="mt-2 rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-300">Contact accepté par le joueur</div>
      </div>
    </div>
  );
}

// Même ordre que features.items dans les dictionnaires.
const VISUALS: { version: Version; soon?: boolean; media: ReactNode }[] = [
  { version: "alpha", media: <Loop name="feat-tracking" position="35% 60%" /> },
  { version: "alpha", media: <Still name="feat-teams" position="50% 70%" /> },
  { version: "alpha", media: <><Still name="feat-wide" /><Shade /><ReviewList /></> },
  { version: "alpha", media: <PitchHeat /> },
  { version: "alpha", media: <><Loop name="feat-raw" position="30% 50%" /><div className="absolute left-3 top-3 rounded-md bg-slate-950/85 px-2 py-1 font-mono text-xs text-white">▶ TV 16:9</div></> },
  { version: "alpha", media: <TwoPhones /> },
  { version: "alpha", media: <Standings /> },
  { version: "alpha", media: <CompareBars /> },
  { version: "alpha", media: <><Still name="feat-teams" position="50% 30%" /><ScoutCard /></> },
];

export function Features() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} id="fonctionnalites" aria-labelledby="features-title" className="shell py-20 lg:py-28">
      <SectionHeading id="features-title" eyebrow={t.features.eyebrow} title={t.features.title} intro={t.features.intro} />
      <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {t.features.items.map((item, index) => {
          const v = VISUALS[index];
          if (!v) return null;
          return (
            <li key={item.title} data-reveal className="panel-card group flex flex-col overflow-hidden rounded-3xl">
              <div className="relative aspect-[16/10] overflow-hidden bg-slate-950 [&_video]:transition-transform [&_video]:duration-700 group-hover:[&_video]:scale-105">
                {v.media}
              </div>
              <div className="flex flex-1 flex-col p-6">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-bold">{item.title}</h3>
                  <span className="flex shrink-0 gap-1.5">
                    {v.soon
                      ? <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">{t.common.soon}</span>
                      : <VersionBadge version={v.version} />}
                  </span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{item.text}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
