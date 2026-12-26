import { Check, CircleDashed, Clock } from "lucide-react";
import { useRef } from "react";

import { useI18n, usePageMeta } from "./i18n";
import { cn } from "./utils";

import { gsap, MOTION_OK, useGSAP, useReveal } from "./gsap";

type Status = "done" | "progress" | "planned";

// Status of each phase, in the order of roadmap.phases. An item moves to "done" once its
// index is listed in DELIVERED for its phase.
const PHASE_STATUS: Status[] = ["progress", "planned", "planned", "planned"];
const DELIVERED: number[][] = [[], [], [], []];

const statusStyle: Record<Status, string> = {
  done: "border-primary/60 bg-primary/15 text-primary",
  progress: "border-gold/60 bg-gold/10 text-gold",
  planned: "border-border bg-surface-2 text-muted-foreground",
};
const statusIcon = { done: Check, progress: Clock, planned: CircleDashed };

export function RoadmapPage() {
  const { t } = useI18n();
  usePageMeta("roadmap");
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);

  // The emerald line grows along the timeline as the page scrolls.
  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia(root);
      mm.add(MOTION_OK, () => {
        gsap.fromTo(
          q("[data-line]"),
          { scaleY: 0, transformOrigin: "top center" },
          {
            scaleY: 1,
            ease: "none",
            scrollTrigger: { trigger: q("[data-timeline]"), start: "top 70%", end: "bottom 70%", scrub: 0.5 },
          },
        );
      });
    },
    { scope: root },
  );

  return (
    <div ref={root} className="shell pb-24 pt-16 lg:pt-24">
      <p className="text-sm font-semibold uppercase tracking-widest text-primary">{t.roadmap.eyebrow}</p>
      <h1 className="mt-3 text-5xl font-extrabold sm:text-6xl">{t.roadmap.pageTitle}</h1>
      <p className="mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">{t.roadmap.pageIntro}</p>

      <div data-timeline className="relative mt-14">
        <div aria-hidden className="absolute bottom-0 left-[7px] top-2 w-0.5 bg-surface-2">
          <div data-line className="size-full bg-primary will-change-transform" />
        </div>
        <ol className="space-y-14">
          {t.roadmap.phases.map((phase, phaseIndex) => {
            const phaseStatus = PHASE_STATUS[phaseIndex] ?? "planned";
            const delivered = DELIVERED[phaseIndex] ?? [];
            return (
              <li key={phase.name} className="relative pl-10">
                <span
                  aria-hidden
                  className={cn(
                    "absolute left-0 top-2 size-4 rounded-full border-2",
                    phaseStatus === "planned" ? "border-gold bg-background" : "border-primary bg-primary",
                  )}
                />
                <div data-reveal>
                  <h2 className="text-3xl font-extrabold sm:text-4xl">{phase.name}</h2>
                  <p className="mt-1 text-sm font-semibold text-gold">
                    <span className="tabular-nums">{phase.period}</span> · {phase.note}
                  </p>
                </div>
                <ul className="mt-6 grid gap-3 md:grid-cols-2">
                  {phase.items.map((item, itemIndex) => {
                    const status: Status = delivered.includes(itemIndex) ? "done" : phaseStatus;
                    const Icon = statusIcon[status];
                    return (
                      <li
                        key={item}
                        data-reveal
                        className="panel-card grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-2xl p-4"
                      >
                        <span className="min-w-0 text-sm text-foreground">{item}</span>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                            statusStyle[status],
                          )}
                        >
                          <Icon className="size-3.5" aria-hidden />
                          {t.roadmap.status[status]}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
