import { useEffect, useRef, useState } from "react";

import { useI18n } from "./i18n";

import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "./gsap";
import { SectionHeading } from "./parts";
import { useMotion } from "./motion";

const COPY = {
  fr: {
    eyebrow: "Une vraie vidéo, pas une maquette",
    title: "Fais défiler : le match SN Boys se transforme en données.",
    intro: "Filmé au téléphone sur un synthétique de Dakar. À gauche du trait, la vidéo brute ; à droite, ce que SUNU MATCH en tire : chaque joueur suivi, le ballon repéré.",
    raw: "Vidéo brute",
    tracked: "Avec SUNU MATCH",
  },
  en: {
    eyebrow: "A real video, not a mock-up",
    title: "Scroll: the SN Boys match turns into data.",
    intro: "Shot on a phone on a synthetic pitch in Dakar. Left of the line, the raw footage; right of it, what SUNU MATCH gets out of it: every player tracked, the ball spotted.",
    raw: "Raw video",
    tracked: "With SUNU MATCH",
  },
};

export function RealMatch() {
  const { lang } = useI18n();
  const c = COPY[lang];
  const { playing } = useMotion();
  const [near, setNear] = useState(false);
  const root = useRef<HTMLElement>(null);
  const raw = useRef<HTMLVideoElement>(null);
  const tracked = useRef<HTMLVideoElement>(null);
  const wipe = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const section = root.current;
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: "200px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    raw.current?.load();
    tracked.current?.load();
  }, [near]);

  useGSAP(
    () => {
      if (!playing) return;
      const mm = gsap.matchMedia(root);
      mm.add(MOTION_OK, () => {
        const vids = [raw.current, tracked.current].filter(Boolean) as HTMLVideoElement[];
        vids.forEach((v) => v.pause());
        const st = ScrollTrigger.create({
          trigger: root.current,
          start: "top top",
          end: "+=1600",
          pin: root.current?.querySelector("[data-pin]") ?? undefined,
          scrub: 0.6,
          onUpdate: (self) => {
            const p = self.progress;
            vids.forEach((v) => {
              if (Number.isFinite(v.duration)) v.currentTime = Math.max(0, Math.min(v.duration - 0.05, p * v.duration));
            });
            const reveal = Math.min(1, Math.max(0, (p - 0.08) / 0.6));
            if (wipe.current) wipe.current.style.clipPath = `inset(0 0 0 ${(1 - reveal) * 100}%)`;
            if (line.current) line.current.style.transform = `translateX(${(1 - reveal) * 100}%)`;
          },
        });
        return () => st.kill();
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [playing], revertOnUpdate: true },
  );

  return (
    <section ref={root} aria-labelledby="real-title" className="relative">
      <div data-pin className="flex min-h-dvh flex-col justify-center py-16">
        <div className="shell">
          <SectionHeading id="real-title" eyebrow={c.eyebrow} title={c.title} intro={c.intro} />
          <div className="relative mt-8 aspect-video overflow-hidden rounded-3xl border border-border bg-surface">
            <video ref={raw} muted playsInline preload="metadata" poster="/media/real-raw.jpg" className="absolute inset-0 size-full object-cover" aria-hidden>
              {near && <source src="/media/real-raw.mp4" type="video/mp4" />}
            </video>
            <div ref={wipe} className="absolute inset-0" style={{ clipPath: "inset(0 0 0 55%)" }}>
              <video ref={tracked} muted playsInline preload="metadata" poster="/media/real-tracked.jpg" className="absolute inset-0 size-full object-cover" aria-hidden>
                {near && <source src="/media/real-tracked.mp4" type="video/mp4" />}
              </video>
            </div>
            <div ref={line} className="pointer-events-none absolute inset-y-0 left-0 w-full" style={{ transform: "translateX(55%)" }} aria-hidden>
              <div className="h-full w-0.5 bg-gold shadow-[0_0_0_1px_rgba(0,0,0,0.3)]" />
            </div>
            <span className="absolute left-4 top-4 rounded-full bg-background/80 px-3 py-1 text-xs font-semibold backdrop-blur">{c.raw}</span>
            <span className="absolute right-4 top-4 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">{c.tracked}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
