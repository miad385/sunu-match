import { ArrowRight, Camera, Play, Pause, Smartphone, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { Button } from "./button";
import { useI18n } from "./i18n";
import { cn } from "./utils";
import { MotionToggle, useMotion } from "./motion";
import { pill } from "./parts";
import { LANDING_MEDIA } from "./media";
import InstallPwa from "../components/InstallPwa";

const HERO_COPY = {
  fr: {
    eyebrow: "Captation téléphone ou caméra · Analyse IA",
    title: "Filme au téléphone. Analyse et diffuse comme un club pro.",
    subtitle:
      "Pose 1 téléphone ou importe la vidéo de ta caméra (180°, action cam). SUNU MATCH produit la caméra TV qui suit le ballon, la vue 2D, les vitesses en km/h, les tirs, les passes et les temps forts.",
    ctaPrimary: "Analyser mon premier match",
    ctaSecondary: "Voir la démo",
    modes: [
      { icon: Smartphone, label: "1 téléphone fixe" },
      { icon: Camera, label: "Caméra 180° ou tactique" },
      { icon: Users, label: "2 téléphones · panoramique (alpha)" },
    ],
    facts: [
      { value: "0 €", label: "matériel imposé" },
      { value: "1", label: "téléphone suffit (Android ou iPhone)" },
      { value: "90 min", label: "match complet & clips 9:16" },
    ],
    viewRaw: "Plan large 180° · IA",
    viewTracked: "Follow-Cam TV · IA",
    caption: "Extrait réel panoramique 105×68 m (SoccerTrack v2) — Follow-Cam TV & suivi intégral 22 joueurs",
  },
  en: {
    eyebrow: "Phone or camera capture · AI match analytics",
    title: "Film on a phone. Analyse and stream like a pro club.",
    subtitle:
      "Set up 1 phone or import from your camera (180°, action cam). SUNU MATCH delivers a TV camera that follows the ball, a 2D view, player speed (km/h), shots, passes and shareable highlights.",
    ctaPrimary: "Analyse my first match",
    ctaSecondary: "See the demo",
    modes: [
      { icon: Smartphone, label: "1 fixed phone" },
      { icon: Camera, label: "180° or tactical camera" },
      { icon: Users, label: "2 phones · panorama (alpha)" },
    ],
    facts: [
      { value: "€0", label: "mandatory hardware" },
      { value: "1", label: "phone is enough (Android or iPhone)" },
      { value: "90 min", label: "full match & 9:16 clips" },
    ],
    viewRaw: "180° Wide AI",
    viewTracked: "AI Follow-Cam TV",
    caption: "Real calibrated 105×68 m panoramic clip (SoccerTrack v2) — TV Follow-Cam & full 22-player tracking",
  },
};

export function Hero() {
  const { lang } = useI18n();
  const c = HERO_COPY[lang];
  const { playing } = useMotion();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [tracked, setTracked] = useState(true);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (playing && !paused) void v.play().catch(() => undefined);
    else v.pause();
  }, [playing, paused, tracked]);

  return (
    <section aria-labelledby="hero-title" className="border-b border-border bg-white">
      <div className="shell grid items-center gap-10 py-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-12 lg:py-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3.5 py-1 text-xs font-semibold text-primary">
            <span className="size-2 rounded-full bg-primary" aria-hidden />
            {c.eyebrow}
          </p>

          <h1 id="hero-title" className="mt-5 text-4xl font-extrabold leading-[1.03] text-foreground sm:text-5xl lg:text-6xl">
            {c.title}
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {c.subtitle}
          </p>

          <ul className="mt-6 flex flex-wrap gap-2">
            {c.modes.map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-foreground"
              >
                <Icon className="size-3.5 text-primary" aria-hidden />
                {label}
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild className={cn(pill, "h-12 px-7 text-base")}>
              <Link to="/login">
                {c.ctaPrimary}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="outline" className={cn(pill, "h-12 border-border bg-white px-7 text-base text-foreground hover:bg-surface")}>
              <a href="#demo-interactive">{c.ctaSecondary}</a>
            </Button>
          </div>
          {/* Installation proposée après l'appel à l'action, avec son bénéfice (audit UX). */}
          <div className="mt-4 max-w-md"><InstallPwa light compact /></div>

          <dl className="mt-9 grid max-w-lg grid-cols-3 gap-4 border-t border-border pt-6">
            {c.facts.map((fact) => (
              <div key={fact.label}>
                <dt className="font-display text-2xl font-extrabold tabular-nums text-foreground sm:text-3xl">
                  {fact.value}
                </dt>
                <dd className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{fact.label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="stage-dark overflow-hidden rounded-3xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
            <div role="group" aria-label="Mode vidéo" className="inline-flex rounded-full bg-white/10 p-1">
              <button
                type="button"
                aria-pressed={tracked}
                onClick={() => setTracked(true)}
                className={cn(
                  "min-h-8 rounded-full px-3 text-xs font-semibold transition-colors",
                  tracked ? "bg-primary text-white" : "text-white/75 hover:text-white",
                )}
              >
                {c.viewTracked}
              </button>
              <button
                type="button"
                aria-pressed={!tracked}
                onClick={() => setTracked(false)}
                className={cn(
                  "min-h-8 rounded-full px-3 text-xs font-semibold transition-colors",
                  !tracked ? "bg-primary text-white" : "text-white/75 hover:text-white",
                )}
              >
                {c.viewRaw}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? "Lire la vidéo" : "Mettre en pause"}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-xs font-medium text-white/85 hover:bg-white/10"
            >
              {paused || !playing ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
              {paused || !playing ? "Play" : "Pause"}
            </button>
          </div>

          <div className={cn("relative bg-slate-950", tracked ? "aspect-video" : "aspect-[2/1]")}>
            <video
              key={tracked ? "follow" : "wide"}
              ref={videoRef}
              muted
              loop
              playsInline
              preload="metadata"
              poster={tracked ? LANDING_MEDIA["demo-follow"].img : LANDING_MEDIA["demo-tracked"].img}
              className={cn("size-full", tracked ? "object-cover" : "object-contain")}
            >
              {(tracked ? LANDING_MEDIA["demo-follow"].mp4 : LANDING_MEDIA["demo-tracked"].mp4) ? (
                <source
                  src={tracked ? LANDING_MEDIA["demo-follow"].mp4 : LANDING_MEDIA["demo-tracked"].mp4}
                  type="video/mp4"
                />
              ) : null}
            </video>
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-white/75">
            <span>{c.caption}</span>
            <MotionToggle className="hidden sm:inline-flex" />
          </div>
        </div>
      </div>
    </section>
  );
}
