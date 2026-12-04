import { useRef } from "react";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion";
import { useI18n, usePageMeta } from "./i18n";
import { PLANS, type Billing } from "./pricing";

import { useReveal } from "./gsap";
import { PitchLines, Segmented, ZoneSwitch } from "./parts";
import { PlanCard } from "./PlanCard";

export function PricingPage({ billing, onBillingChange }: { billing: Billing; onBillingChange: (billing: Billing) => void }) {
  const { t } = useI18n();
  usePageMeta("pricing");
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);

  return (
    <div ref={root} className="relative isolate overflow-hidden">
      <PitchLines className="h-[36rem]" />
      <section aria-labelledby="pricing-title" className="shell pb-16 pt-16 lg:pt-24">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">{t.pricing.eyebrow}</p>
        <h1 id="pricing-title" className="mt-3 text-5xl font-extrabold sm:text-6xl">
          {t.pricing.pageTitle}
        </h1>
        <p className="mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">{t.pricing.pageIntro}</p>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <ZoneSwitch />
          <Segmented<Billing>
            label={t.pricing.billing}
            value={billing}
            onChange={onBillingChange}
            options={[
              { value: "monthly", label: t.pricing.monthly },
              { value: "annual", label: t.pricing.annual },
            ]}
          />
        </div>

        <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {PLANS.map((plan) => (
            <li key={plan.id}>
              <PlanCard plan={plan} billing={billing} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="faq-title" className="shell max-w-3xl pb-24">
        <h2 id="faq-title" className="text-3xl font-extrabold sm:text-4xl">
          {t.pricing.faqTitle}
        </h2>
        <Accordion type="single" collapsible className="mt-6">
          {t.pricing.faq.map((item, index) => (
            <AccordionItem key={item.q} value={`faq-${index}`}>
              <AccordionTrigger className="min-h-12 text-left text-base font-semibold">{item.q}</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground sm:text-base">{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </div>
  );
}
