import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useRef } from "react";

import { useI18n } from "./i18n";
import { cn } from "./utils";

import { useReveal } from "./gsap";
import { SectionHeading } from "./parts";

export function RoadmapPreview() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} aria-labelledby="roadmap-preview-title" className="border-y border-border bg-surface/50">
      <div className="shell py-20 lg:py-28">
        <SectionHeading id="roadmap-preview-title" eyebrow={t.roadmap.eyebrow} title={t.roadmap.previewTitle} />
        <ol className="relative mt-12 grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
          <li aria-hidden className="absolute inset-x-0 top-2 hidden h-px bg-border lg:block" />
          {t.roadmap.phases.map((phase, index) => (
            <li key={phase.name} data-reveal className="relative">
              <span
                aria-hidden
                className={cn(
                  "block size-4 rounded-full border-2",
                  index === 0 ? "border-primary bg-primary" : "border-gold bg-background",
                )}
              />
              <h3 className="mt-4 text-2xl font-extrabold">{phase.name}</h3>
              <p className="mt-1 text-sm font-semibold tabular-nums text-gold">{phase.period}</p>
              <p className="mt-2 text-sm text-muted-foreground">{phase.summary}</p>
            </li>
          ))}
        </ol>
        <Link
          to="/roadmap"
          className="mt-10 inline-flex min-h-11 items-center gap-2 rounded-full text-sm font-semibold text-primary hover:underline"
        >
          {t.roadmap.seeAll}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
