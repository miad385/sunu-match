import { Camera, Check, Cpu, UploadCloud } from "lucide-react";
import { useRef } from "react";

import dashboardImg from "./assets/dashboard.webp";
import { useI18n } from "./i18n";

import { gsap, MOTION_OK, useGSAP, useReveal } from "./gsap";
import { PitchLines, SectionHeading } from "./parts";

const ICONS = [Camera, UploadCloud, Cpu, Check];
const chip = "glass absolute inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground";

export function HowItWorks() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  // Desktop only: the section pins and the scroll scrubs through the four steps while the
  // dashboard fills with overlays. On phones (and with reduced motion) everything is simply shown.
  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia(root);
      mm.add(`(min-width: 1024px) and ${MOTION_OK}`, () => {
        const steps = q("[data-step]");
        const layers = q("[data-layer]");
        gsap.set(steps, { opacity: 0.5 });
        gsap.set(layers, { autoAlpha: 0 });
        gsap.set(q("[data-progress]"), { scaleX: 0, transformOrigin: "left center" });

        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: { trigger: q("[data-pin]"), start: "top top", end: "+=2400", pin: true, scrub: 0.6 },
        });
        tl.to(q("[data-progress]"), { scaleX: 1, duration: steps.length }, 0);
        steps.forEach((step, index) => {
          tl.to(step, { opacity: 1, duration: 0.3 }, index);
          const layer = layers[index];
          if (layer) tl.to(layer, { autoAlpha: 1, duration: 0.5 }, index + 0.15);
          if (index < steps.length - 1) tl.to(step, { opacity: 0.5, duration: 0.3 }, index + 0.9);
        });
      });
    },
    { scope: root },
  );

  return (
    <section ref={root} id="comment-ca-marche" aria-labelledby="how-title" className="relative isolate overflow-hidden">
      <PitchLines />
      <div data-pin className="shell flex flex-col justify-center py-20 lg:min-h-dvh lg:py-24">
        <SectionHeading id="how-title" eyebrow={t.how.eyebrow} title={t.how.title} />
        <div className="mt-6 hidden h-1 overflow-hidden rounded-full bg-surface-2 lg:block" aria-hidden>
          <div data-progress className="h-full rounded-full bg-primary will-change-transform" />
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
          <ol className="space-y-5">
            {t.how.steps.map((step, index) => {
              const Icon = ICONS[index] ?? Check;
              return (
                <li key={step.title} data-step className="glass flex gap-4 rounded-2xl p-5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold">
                      <span className="mr-2 tabular-nums text-gold">{index + 1}.</span>
                      {step.title}
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="relative overflow-hidden rounded-3xl border border-border shadow-glow">
            <img
              src={dashboardImg}
              alt={t.how.alt}
              loading="lazy"
              width={1400}
              height={1045}
              className="aspect-[1400/1045] w-full object-cover"
            />
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div data-layer className="absolute inset-0">
                <span className={`${chip} left-[3%] top-[4%]`}>
                  <span className="live-dot size-2 text-live" />
                  {t.how.chips.rec}
                </span>
              </div>
              <div data-layer className="absolute inset-0">
                <span className={`${chip} bottom-[5%] left-[3%] max-sm:hidden`}>
                  <UploadCloud className="size-3.5 text-primary" />
                  {t.how.chips.upload}
                </span>
              </div>
              <div data-layer className="absolute inset-0">
                <span className={`${chip} left-[30%] top-[4%] max-sm:hidden`}>
                  <Cpu className="size-3.5 text-neon" />
                  {t.how.chips.detect}
                </span>
              </div>
              <div data-layer className="absolute inset-0">
                <span className={`${chip} bottom-[5%] right-[3%] border-primary/60`}>
                  <Check className="size-3.5 text-primary" />
                  {t.how.chips.done}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
