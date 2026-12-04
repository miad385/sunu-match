import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "./button";
import { useI18n } from "./i18n";
import { cn } from "./utils";

import { gsap, MOTION_OK, useGSAP } from "./gsap";
import { MotionToggle, useMotion } from "./motion";
import { LiveBadge, pill } from "./parts";

const KICKOFF = 68 * 60 + 14;

function Scoreboard() {
  const { t } = useI18n();
  const { playing } = useMotion();
  const [seconds, setSeconds] = useState(KICKOFF);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setSeconds((s) => (s >= 90 * 60 ? 45 * 60 : s + 1)), 1000);
    return () => window.clearInterval(id);
  }, [playing]);

  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div
      data-scoreboard
      role="img"
      aria-label={t.hero.scoreboard}
      className="absolute right-4 top-5 rounded-xl border border-border bg-background/80 px-4 py-3 backdrop-blur sm:right-8 sm:top-8"
    >
      <div aria-hidden className="flex items-center gap-3 font-display font-extrabold tabular-nums">
        <span className="text-xs tracking-wider text-muted-foreground">SNB</span>
        <span className="text-2xl text-primary">2</span>
        <span className="text-muted-foreground">–</span>
        <span className="text-2xl text-gold">1</span>
        <span className="text-xs tracking-wider text-muted-foreground">DSC</span>
      </div>
      <div aria-hidden className="mt-1.5 flex items-center justify-between gap-3">
        <LiveBadge>{t.hero.live}</LiveBadge>
        <span className="text-sm font-semibold tabular-nums text-foreground">{clock}</span>
      </div>
    </div>
  );
}

/** Vraie vidéo d'un match SN Boys à Dakar, avec le suivi des joueurs et du ballon. */
function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const { playing } = useMotion();
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (playing && !reduced) void v.play().catch(() => undefined);
    else v.pause();
  }, [playing, reduced]);

  return (
    <video
      ref={ref}
      muted
      loop
      playsInline
      preload="none"
      poster="/media/hero.jpg"
      aria-hidden
      className="absolute inset-0 -z-20 size-full object-cover object-[40%_center]"
    >
      <source src="/media/hero.webm" type="video/webm" />
      <source src="/media/hero.mp4" type="video/mp4" />
    </video>
  );
}

export function Hero() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia(root);
      mm.add(MOTION_OK, () => {
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        tl.from(q("[data-hero-badge]"), { autoAlpha: 0, y: 16, duration: 0.5 })
          .from(q("[data-word]"), { yPercent: 115, duration: 0.8, stagger: 0.09 }, "<0.1")
          .from(q("[data-hero-fade]"), { autoAlpha: 0, y: 20, duration: 0.6, stagger: 0.1 }, "-=0.45")
          .from(q("[data-scoreboard]"), { autoAlpha: 0, y: -16, duration: 0.6 }, "<");

        gsap.from(q("[data-count]"), {
          textContent: 0,
          duration: 1.6,
          ease: "power2.out",
          snap: { textContent: 1 },
          stagger: 0.15,
          scrollTrigger: { trigger: q("[data-counters]"), start: "top 95%", once: true },
        });
      });
    },
    { scope: root },
  );

  return (
    <section
      ref={root}
      aria-labelledby="hero-title"
      className="relative isolate flex min-h-[calc(100dvh-4rem)] items-end overflow-hidden"
    >
      <HeroVideo />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="hero-veil absolute inset-0" />
      </div>

      <Scoreboard />

      <div className="shell pb-10 pt-32 sm:pb-14">
        <p
          data-hero-badge
          className="glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold text-foreground sm:text-sm"
        >
          <span className="size-2 rounded-full bg-gold" aria-hidden />
          {t.hero.badge}
        </p>

        <h1 id="hero-title" className="mt-5 text-5xl font-extrabold leading-[0.95] sm:text-7xl lg:text-8xl">
          {t.hero.title.map((line, lineIndex) => (
            <span key={lineIndex} className="block">
              {line.split(" ").map((word, wordIndex) => (
                <span key={wordIndex} className="-my-[0.12em] inline-block overflow-hidden py-[0.12em] align-bottom">
                  <span
                    data-word
                    className={cn(
                      "inline-block will-change-transform",
                      lineIndex === t.hero.title.length - 1 && "text-brand",
                    )}
                  >
                    {word}
                  </span>
                  {" "}
                </span>
              ))}
            </span>
          ))}
        </h1>

        <p data-hero-fade className="mt-6 max-w-2xl text-base text-foreground/90 sm:text-lg">
          {t.hero.subtitle}
        </p>

        <div data-hero-fade className="mt-8 flex flex-wrap gap-3">
          <Button asChild className={cn(pill, "h-12 px-7 text-base")}>
            <Link to="/login">
              {t.hero.ctaPrimary}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="outline" className={cn(pill, "glass h-12 px-7 text-base")}>
            <Link to="/#comment-ca-marche">
              {t.hero.ctaSecondary}
            </Link>
          </Button>
        </div>

        <div data-hero-fade className="mt-10 flex flex-wrap items-end justify-between gap-6">
          <ul data-counters className="grid max-w-xl grid-cols-3 gap-4 sm:gap-10">
            {t.hero.counters.map((counter) => (
              <li key={counter.label}>
                <span data-count className="block font-display text-4xl font-extrabold tabular-nums text-primary sm:text-5xl">
                  {counter.value}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground sm:text-sm">{counter.label}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <p className="hidden text-xs text-muted-foreground sm:block">{t.hero.alt}</p>
            <MotionToggle />
          </div>
        </div>
      </div>
    </section>
  );
}
