import { Check } from "lucide-react";
import { useRef } from "react";

import liveImg from "./assets/live.webp";
import { useI18n } from "./i18n";

import { useReveal } from "./gsap";

export function LiveSection() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} aria-labelledby="live-title" className="border-y border-border bg-surface">
      <div className="shell grid gap-10 py-20 lg:grid-cols-2 lg:items-center lg:py-28">
        <div data-reveal className="relative overflow-hidden rounded-3xl border border-border bg-slate-950">
          <img
            src={liveImg}
            alt={t.live.alt}
            loading="eager"
            width={1400}
            height={1045}
            className="aspect-[1400/1045] w-full object-cover"
          />
        </div>
        <div data-reveal>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-red-300 bg-red-50 px-3 py-1 text-xs font-bold tracking-wider text-red-700">
              <span className="live-dot size-2 text-live" aria-hidden />
              {t.live.live}
            </span>
            <span className="rounded-full border border-gold/50 px-3 py-1 text-xs font-semibold text-gold">
              {t.live.badge}
            </span>
          </div>
          <h2 id="live-title" className="mt-5 text-3xl font-extrabold leading-tight sm:text-4xl lg:text-5xl">
            {t.live.title}
          </h2>
          <p className="mt-4 text-base text-muted-foreground sm:text-lg">{t.live.text}</p>
          <ul className="mt-6 space-y-3">
            {t.live.points.map((point) => (
              <li key={point} className="flex gap-3 text-sm text-foreground sm:text-base">
                <Check className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
