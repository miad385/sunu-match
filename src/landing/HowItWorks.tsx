import { Camera, Check, QrCode, Smartphone, UploadCloud } from "lucide-react";
import { useRef } from "react";

import dashboardImg from "./assets/dashboard.webp";
import { useI18n } from "./i18n";
import { useReveal } from "./gsap";
import { SectionHeading } from "./parts";

const ICONS = [Smartphone, UploadCloud, Camera, Check];

export function HowItWorks() {
  const { lang, t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} id="comment-ca-marche" aria-labelledby="how-title" className="border-y border-border bg-white py-16 lg:py-24">
      <div className="shell">
        <SectionHeading
          id="how-title"
          eyebrow={t.how.eyebrow}
          title={t.how.title}
          intro={
            lang === "fr"
              ? "1 téléphone sur trépied suffit pour démarrer. Ajoute un 2ᵉ ou 3ᵉ téléphone en mode SUNU Sync pour couvrir tout le terrain en panoramique — sur Android et iPhone."
              : "1 phone on a tripod is enough to start. Add a 2nd or 3rd phone in SUNU Sync mode to cover the full pitch in wide panoramic — on both Android and iOS."
          }
        />

        <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <ol className="space-y-4 lg:sticky lg:top-24">
            {t.how.steps.map((step, index) => {
              const Icon = ICONS[index] ?? Check;
              return (
                <li key={step.title} data-reveal className="panel-card flex gap-4 rounded-2xl p-5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-foreground sm:text-lg">
                      <span className="mr-2 tabular-nums text-primary">0{index + 1}.</span>
                      {step.title}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="space-y-6">
            <div data-reveal className="overflow-hidden rounded-3xl border border-border bg-surface shadow-sm">
              <img
                src={dashboardImg}
                alt={t.how.alt}
                loading="lazy"
                width={1400}
                height={1045}
                className="aspect-[1400/1045] w-full object-cover"
              />
            </div>

            <div data-reveal className="panel-card rounded-3xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-bold text-gold">
                  <QrCode className="size-3.5" aria-hidden />
                  {lang === "fr" ? "SUNU Sync · Multi-caméras 180° (V2)" : "SUNU Sync · Multi-cam 180° (V2)"}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">Android + iOS</span>
              </div>
              <h3 className="mt-3 text-lg font-extrabold text-foreground">
                {lang === "fr"
                  ? "1 téléphone, 2 en panoramique ou 3 (panoramique + TV)"
                  : "1 phone, 2 panoramic phones or 3 (panoramic + TV)"}
              </h3>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {lang === "fr"
                  ? "1 téléphone fixe ou 2 téléphones panoramiques côte à côte produisent une diffusion TV 100 % Follow-Cam + le radar 2D. Ajoute un 3ᵉ téléphone pour l’angle TV/but : SUNU Sync recalcule la ligne du temps et fusionne les vues."
                  : "1 fixed phone or 2 side-by-side panoramic phones produce 100% AI Follow-Cam TV plus 2D radar. Add a 3rd phone behind the goal or close-up TV angle: SUNU Sync aligns clocks and merges views."}
              </p>
              <svg viewBox="0 0 360 110" className="mt-4 w-full rounded-2xl bg-[#0f3d21] p-2" aria-hidden>
                <rect x="12" y="14" width="336" height="82" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
                <line x1="180" y1="14" x2="180" y2="96" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
                <circle cx="180" cy="55" r="18" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
                <polygon points="180,96 24,22 185,22" fill="rgba(16,185,129,0.22)" />
                <polygon points="180,96 175,22 336,22" fill="rgba(245,158,11,0.22)" />
                <rect x="171" y="92" width="18" height="10" rx="2" fill="#ffffff" />
                <circle cx="176" cy="97" r="2" fill="#00995d" />
                <circle cx="184" cy="97" r="2" fill="#d97706" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
