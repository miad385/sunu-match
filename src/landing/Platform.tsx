import {
  ArrowRight, Building2, ClipboardList, Flag, Heart, Search, Shirt, Trophy, Users, Video, Zap, type LucideIcon,
} from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";

import { useReveal } from "./gsap";
import { useI18n } from "./i18n";
import { SectionHeading, pill } from "./parts";
import { cn } from "./utils";

const ICONS: Record<string, LucideIcon> = {
  player: Shirt, coach: ClipboardList, team_manager: Users, club: Building2, organizer: Trophy,
  referee: Flag, camera: Video, fan: Heart, recruiter: Search,
};

/**
 * « Pour qui » : un sélecteur de rôle et l'aperçu de l'espace correspondant (tableau de bord
 * stylisé de l'application). Montre l'étendue de la plateforme sans empiler dix sections.
 */
export function Platform() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  useReveal(root);

  /** Sélectionne un rôle et garde son onglet visible dans la barre défilante (téléphone). */
  function select(i: number) {
    setActive(i);
    tabs.current[i]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  const p = t.platform;
  const role = p.roles[active] ?? p.roles[0];
  const Icon = ICONS[role.id] ?? Users;

  // Flèches gauche / droite entre les onglets (motif d'onglets accessible).
  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const n = p.roles.length;
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % n
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + n) % n
        : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    select(next);
    tabs.current[next]?.focus();
  }

  return (
    <section ref={root} id="pour-qui" aria-labelledby="platform-title" className="shell py-20 lg:py-28">
      <SectionHeading id="platform-title" eyebrow={p.eyebrow} title={p.title} intro={p.intro} />

      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
        <div data-reveal className="min-w-0 space-y-6">
          <div role="tablist" aria-label={p.tabsLabel} aria-orientation="horizontal"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
            {p.roles.map((r, i) => {
              const RIcon = ICONS[r.id] ?? Users;
              const on = i === active;
              return (
                <button
                  key={r.id}
                  ref={(el) => { tabs.current[i] = el; }}
                  role="tab"
                  id={`role-tab-${r.id}`}
                  aria-selected={on}
                  aria-controls="role-panel"
                  tabIndex={on ? 0 : -1}
                  onClick={() => select(i)}
                  onKeyDown={(e) => onKey(e, i)}
                  className={cn(
                    "flex min-h-[48px] shrink-0 items-center gap-2 rounded-2xl border px-3.5 text-sm font-semibold transition-colors",
                    on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card text-foreground hover:border-foreground/25",
                  )}
                >
                  <RIcon className="size-4 shrink-0" aria-hidden />
                  {r.label}
                </button>
              );
            })}
          </div>

          <div id="role-panel" role="tabpanel" aria-labelledby={`role-tab-${role.id}`} key={role.id} className="platform-swap space-y-4">
            <h3 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">{role.headline}</h3>
            <ul className="space-y-3">
              {role.points.map((pt) => (
                <li key={pt} className="flex gap-3 text-base text-muted-foreground">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />
                  {pt}
                </li>
              ))}
            </ul>
            <Link to="/login" className={cn(pill, "inline-flex items-center gap-2 bg-foreground text-background hover:opacity-90")}>
              {p.cta} <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>

        {/* Aperçu stylisé de l'espace (mêmes codes visuels que l'application). */}
        <figure data-reveal className="stage-dark min-w-0 overflow-hidden rounded-3xl" aria-label={`${p.preview} : ${role.label}`}>
          <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
            <span className="size-2.5 rounded-full bg-white/20" aria-hidden />
            <span className="size-2.5 rounded-full bg-white/20" aria-hidden />
            <span className="size-2.5 rounded-full bg-white/20" aria-hidden />
            <span className="ml-3 min-w-0 truncate text-xs text-white/50">sunu-match.app/e/{role.id}</span>
            <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/60">{p.illustration}</span>
          </div>
          <div className="grid grid-cols-[56px_minmax(0,1fr)] sm:grid-cols-[180px_minmax(0,1fr)]">
            <div className="space-y-1.5 border-r border-white/10 p-2 sm:p-3" aria-hidden>
              <div className="mb-3 flex items-center gap-2 rounded-xl bg-white/5 p-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/25 text-primary"><Icon className="size-4" /></span>
                <span className="hidden truncate text-xs font-semibold text-white sm:block">{role.label}</span>
              </div>
              {[0, 1, 2, 3, 4].map((k) => (
                <div key={k} className={cn("flex h-8 items-center gap-2 rounded-lg px-2", k === 0 ? "bg-primary/20" : "")}>
                  <span className={cn("size-3.5 rounded", k === 0 ? "bg-primary" : "bg-white/20")} />
                  <span className={cn("hidden h-2 rounded-full sm:block", k === 0 ? "w-16 bg-white/70" : "w-20 bg-white/15")} />
                </div>
              ))}
            </div>
            <div key={role.id} className="platform-swap space-y-4 p-4 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">{role.label}</p>
              <div className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Zap className="size-4" aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">{p.todo}</span>
                  <span className="block text-sm font-semibold text-white">{role.todo}</span>
                </span>
              </div>
              <dl className="grid grid-cols-3 gap-2 sm:gap-3">
                {role.tiles.map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-white/10 bg-white/5 p-2.5 sm:p-3">
                    <dt className="truncate text-[10px] text-white/60 sm:text-xs">{k}</dt>
                    <dd className="mt-1 font-display text-lg font-extrabold tabular-nums text-white sm:text-2xl">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="space-y-2" aria-hidden>
                {[78, 62, 70].map((w, k) => (
                  <div key={k} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
                    <span className="size-6 rounded-md bg-white/15" />
                    <span className="h-2 rounded-full bg-white/20" style={{ width: `${w}%` }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </figure>
      </div>

      <ul data-reveal className="mt-10 flex flex-wrap gap-2" aria-label={p.eyebrow}>
        {p.links.map((l) => (
          <li key={l} className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium text-muted-foreground">{l}</li>
        ))}
      </ul>
    </section>
  );
}
