import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useRef } from "react";

import { useI18n } from "./i18n";
import { getPlan } from "./pricing";

import { useReveal } from "./gsap";
import { SectionHeading, ZoneSwitch } from "./parts";
import { PlanCard } from "./PlanCard";

const PREVIEW = [getPlan("equipe"), getPlan("club"), getPlan("pass")];

export function PricingPreview() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} aria-labelledby="pricing-preview-title" className="shell py-20 lg:py-28">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHeading id="pricing-preview-title" eyebrow={t.pricing.eyebrow} title={t.pricing.previewTitle} />
        <ZoneSwitch />
      </div>
      <ul className="mt-12 grid gap-6 md:grid-cols-3">
        {PREVIEW.map((plan) => (
          <li key={plan.id}>
            <PlanCard plan={plan} />
          </li>
        ))}
      </ul>
      <Link
        to="/tarifs"
        className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-full text-sm font-semibold text-primary hover:underline"
      >
        {t.pricing.seeAll}
        <ArrowRight className="size-4" aria-hidden />
      </Link>
    </section>
  );
}
