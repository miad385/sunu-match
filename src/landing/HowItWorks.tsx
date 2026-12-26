import { ArrowRight, Camera, Check, QrCode, Smartphone, UploadCloud } from "lucide-react";
import { Link } from "react-router-dom";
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
              ? "Un téléphone sur trépied suffit pour démarrer. Pour un grand terrain, passe en mode 2 téléphones : l’app te dit où les placer et réunit les deux vidéos en une seule vue — sur Android et iPhone."
              : "One phone on a tripod is enough to start. For a big pitch, switch to 2-phone mode: the app tells you where to place them and combines both videos into a single view — on Android and iPhone."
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

            <div data-reveal className="panel-card overflow-hidden rounded-3xl">
              <video
                src="/media/mode-2-telephones.mp4"
                poster="/media/mode-2-telephones.jpg"
                controls
                playsInline
                preload="none"
                className="aspect-video w-full bg-slate-950"
                aria-label={lang === "fr" ? "Vidéo : le mode 2 téléphones en 50 secondes" : "Video: 2-phone mode in 50 seconds"}
              />
              <div className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                    <QrCode className="size-3.5" aria-hidden />
                    {lang === "fr" ? "Mode 2 téléphones · Alpha" : "2-phone mode · Alpha"}
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground">Android + iOS</span>
                </div>
                <h3 className="mt-3 text-lg font-extrabold text-foreground">
                  {lang === "fr" ? "Tout le terrain, même en 11 contre 11" : "The whole pitch, even 11-a-side"}
                </h3>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {lang === "fr"
                    ? "Un mât à la ligne médiane, un téléphone par moitié. Le calculateur donne la hauteur, le recul et l’angle ; l’assistant de cadrage et le signal de synchro font le reste."
                    : "One mast at the halfway line, one phone per half. The calculator gives height, distance and angle; the framing assistant and sync signal do the rest."}
                </p>
                <Link to="/materiel" className="mt-4 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                  {lang === "fr" ? "Calculer mon placement" : "Calculate my placement"} <ArrowRight className="size-4" aria-hidden />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
