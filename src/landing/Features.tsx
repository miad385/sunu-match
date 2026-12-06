import { useEffect, useRef, type ReactNode } from "react";

import { useI18n } from "./i18n";
import { cn } from "./utils";

import { useReveal } from "./gsap";
import { useMotion } from "./motion";
import { LiveBadge, SectionHeading, VersionBadge, type Version } from "./parts";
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
      loading="eager"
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

function RolesStack() {
  const roles = ["Joueur", "Coach", "Club", "Organisateur", "Caméraman"];
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#0b111a]">
      <div className="flex flex-wrap justify-center gap-2 px-6">
        {roles.map((r) => (
          <span key={r} className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white">
            {r}
          </span>
        ))}
      </div>
    </div>
  );
}

function ScoreBug({ sponsor = false }: { sponsor?: boolean }) {
  return (
    <>
      <div className="absolute left-3 top-3 flex items-center gap-2 rounded-md bg-slate-950/90 px-2.5 py-1 font-display text-sm font-extrabold tabular-nums text-white backdrop-blur">
        <span className="text-[10px] tracking-wider text-white/70">SNB</span>
        <span className="text-emerald-400">2</span>
        <span className="text-white/60">–</span>
        <span className="text-amber-400">1</span>
        <span className="text-[10px] tracking-wider text-white/70">DSC</span>
        <span className="ml-1 border-l border-white/20 pl-2 text-xs font-semibold">68'</span>
      </div>
      {sponsor ? (
        <div className="absolute bottom-3 right-3 rounded-md bg-amber-500 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-950">
          Ton sponsor ici
        </div>
      ) : null}
    </>
  );
}

function Caption() {
  return (
    <div className="absolute inset-x-4 bottom-4 space-y-1 text-center">
      <p className="mx-auto w-fit rounded bg-slate-950/85 px-2.5 py-1 text-xs text-white backdrop-blur">« Quelle frappe ! Le ballon termine au fond. »</p>
      <p className="mx-auto w-fit rounded bg-slate-950/85 px-2.5 py-1 text-xs text-amber-300 backdrop-blur">
        « Bal bi dugg na ! » — Wolof
      </p>
    </div>
  );
}

// Même ordre que features.items dans les dictionnaires.
const VISUALS: { version: Version; soon?: boolean; media: ReactNode }[] = [
  { version: "alpha", media: <Loop name="feat-tracking" position="35% 60%" /> },
  { version: "alpha", media: <Loop name="feat-wide" /> },
  { version: "alpha", media: <Still name="feat-teams" position="50% 70%" /> },
  { version: "alpha", media: <><Loop name="feat-raw" /><div className="stage-dark rounded-full absolute right-3 top-3"><LiveBadge>Coup de sifflet · 24'</LiveBadge></div></> },
  { version: "alpha", media: <><Still name="feat-wide" /><Shade /><ReviewList /></> },
  { version: "v1", media: <PitchHeat /> },
  { version: "beta", media: <><Loop name="feat-raw" position="30% 50%" /><div className="absolute left-3 top-3 rounded-md bg-slate-950/85 px-2 py-1 font-mono text-xs text-white">▶ 00:12 · Temps fort</div></> },
  { version: "alpha", media: <RolesStack /> },
  { version: "beta", soon: true, media: <><Loop name="feat-wide" /><div className="stage-dark rounded-full absolute right-3 top-3"><LiveBadge>Direct</LiveBadge></div><ScoreBug /></> },
  { version: "beta", soon: true, media: <><Loop name="feat-raw" /><Shade /><Caption /></> },
  { version: "beta", soon: true, media: <><Loop name="feat-tracking" position="70% 50%" /><ScoreBug sponsor /></> },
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
                    {v.soon ? <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">{t.common.soon}</span> : null}
                    <VersionBadge version={v.version} />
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
