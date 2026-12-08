import { Link } from "react-router-dom";
import { Check } from "lucide-react";

import { Button } from "./button";
import { useI18n } from "./i18n";
import { annualTotal, formatAmount, planAmount, type Billing, type Plan } from "./pricing";
import { cn } from "./utils";

import { pill } from "./parts";

export function PlanCard({ plan, billing = "monthly" }: { plan: Plan; billing?: Billing }) {
  const { t, lang, zone } = useI18n();
  const copy = t.pricing.plans[plan.id];
  const price = formatAmount(planAmount(plan, zone, billing), zone, lang);
  const showYearly = plan.kind === "subscription" && billing === "annual";

  return (
    <article
      data-reveal
      className={cn("panel-card relative flex h-full flex-col rounded-3xl p-6", plan.featured && "ring-2 ring-primary")}
    >
      {plan.featured ? (
        <p className="absolute -top-3 left-6 rounded-full bg-gold px-3 py-1 text-xs font-bold text-primary-foreground">
          {t.pricing.mostChosen}
        </p>
      ) : null}
      <h3 className="text-xl font-extrabold">{copy.name}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{copy.tagline}</p>

      <p className="mt-6">
        {plan.kind === "quote" ? (
          <span className="block text-sm font-semibold text-gold">
            {t.pricing.quote}, {t.pricing.from}
          </span>
        ) : null}
        <span className="font-display text-4xl font-extrabold tabular-nums tracking-tight">{price}</span>{" "}
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {t.common.ht} {plan.kind === "perMatch" ? t.common.perMatch : t.common.perMonth}
        </span>
      </p>
      <p className="mt-1 min-h-5 text-xs text-muted-foreground">
        {showYearly
          ? `${t.pricing.billedYearly} ${formatAmount(annualTotal(plan, zone), zone, lang)} ${t.common.ht} ${t.pricing.perYear}`
          : null}
      </p>

      <ul className="mt-5 flex-1 space-y-2.5">
        {copy.features.map((feature) => (
          <li key={feature} className="flex gap-2.5 text-sm text-foreground">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            {feature}
          </li>
        ))}
      </ul>

      <Button
        asChild
        variant={plan.featured ? "default" : "outline"}
        className={cn(pill, "mt-7 w-full", !plan.featured && "bg-transparent")}
      >
        {/* CTA nommé par offre + ?offre= pour mesurer l'intention (audit CRO). */}
        <Link to={`/login?offre=${plan.id}`}>
          {plan.kind === "quote" ? t.pricing.ctaQuote : plan.kind === "free" ? t.pricing.ctaFree : `${t.pricing.cta} ${copy.name}`}
        </Link>
      </Button>
    </article>
  );
}
