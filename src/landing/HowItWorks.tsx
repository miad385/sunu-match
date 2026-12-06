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
              ? "1 téléphone sur trépied suffit pour démarrer. Ajoute un 2ᵉ ou 3ᵉ téléphone en mode SUNU Sync pour couvrir tout le terrain comme un système Veo Go — sur Android et iPhone."
              : "1 phone on a tripod is enough to start. Add a 2nd or 3rd phone in SUNU Sync mode to cover the full pitch like Veo Go — on both Android and iPhone."
          }
        />

        <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <ol className="space-y-4">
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
                loading="eager"
                width={1400}
                height={1045}
                className="aspect-[1400/1045] w-full object-cover"
              />
            </div>

            <div data-reveal className="panel-card rounded-3xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-bold text-gold">
                  <QrCode className="size-3.5" aria-hidden />
                  {lang === "fr" ? "SUNU Sync · Style Veo Go (V2)" : "SUNU Sync · Veo Go Style (V2)"}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">Android + iOS</span>
              </div>
              <h3 className="mt-3 text-lg font-extrabold text-foreground">
                {lang === "fr"
                  ? "2 à 3 téléphones synchronisés par QR Code"
                  : "2 to 3 smartphones synced via QR Code"}
              </h3>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {lang === "fr"
                  ? "Un téléphone maître génère le QR Code, les autres filment la seconde moitié ou un angle but. L’analyse recale les horloges et fusionne les deux vues dans le même radar 2D."
                  : "One master phone shows a QR code while the others cover the opposite half or behind the goal. The pipeline syncs clocks and merges detections into one 2D radar."}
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
