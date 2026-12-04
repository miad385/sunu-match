import { useRef } from "react";

import { useI18n } from "./i18n";
import { cn } from "./utils";

import { gsap, useGSAP } from "./gsap";
import { useMotion } from "./motion";

export function TrustMarquee() {
  const { t } = useI18n();
  const { playing } = useMotion();
  const root = useRef<HTMLElement>(null);

  // The track holds two identical halves; sliding it by half its width loops seamlessly.
  useGSAP(
    () => {
      if (!playing) return;
      gsap.to("[data-track]", { xPercent: -50, duration: 36, ease: "none", repeat: -1 });
    },
    { scope: root, dependencies: [playing], revertOnUpdate: true },
  );

  const row = (hidden: boolean) => (
    <ul
      aria-hidden={hidden || undefined}
      className={cn("flex shrink-0 items-center gap-8 pr-8", !playing && "flex-wrap justify-center pr-0")}
    >
      {(playing ? [...t.trust.items, ...t.trust.items, ...t.trust.items] : t.trust.items).map((item, index) => (
        <li key={index} className="flex items-center gap-8 whitespace-nowrap text-sm font-semibold text-foreground sm:text-base">
          {item}
          <span className="size-1.5 rounded-full bg-primary" aria-hidden />
        </li>
      ))}
    </ul>
  );

  return (
    <section ref={root} aria-label={t.trust.label} className="overflow-hidden border-y border-border bg-surface/60 py-5">
      <div data-track className={cn("flex", playing ? "w-max will-change-transform" : "shell justify-center")}>
        {row(false)}
        {playing ? row(true) : null}
      </div>
    </section>
  );
}
