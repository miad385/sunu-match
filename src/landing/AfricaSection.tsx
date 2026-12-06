import { Languages, MapPin, Wallet, Wifi } from "lucide-react";
import { useRef } from "react";

import communityImg from "./assets/community.webp";
import { useI18n } from "./i18n";

import { useReveal } from "./gsap";
import { SectionHeading } from "./parts";

const ICONS = [MapPin, Wifi, Wallet, Languages];

export function AfricaSection() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} aria-labelledby="africa-title" className="shell grid gap-10 py-20 lg:grid-cols-2 lg:items-center lg:py-28">
      <div>
        <SectionHeading id="africa-title" eyebrow={t.africa.eyebrow} title={t.africa.title} />
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {t.africa.points.map((point, index) => {
            const Icon = ICONS[index] ?? MapPin;
            return (
              <li key={point.title} data-reveal className="panel-card rounded-2xl p-5">
                <Icon className="size-5 text-gold" aria-hidden />
                <h3 className="mt-3 text-base font-bold">{point.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{point.text}</p>
              </li>
            );
          })}
        </ul>
      </div>
      <div data-reveal className="overflow-hidden rounded-3xl border border-border bg-surface lg:order-first">
        <img
          src={communityImg}
          alt={t.africa.alt}
          loading="eager"
          width={1400}
          height={1045}
          className="aspect-[1400/1045] w-full object-cover"
        />
      </div>
    </section>
  );
}
