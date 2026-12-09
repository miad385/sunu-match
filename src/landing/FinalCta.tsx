import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useRef } from "react";

import { Button } from "./button";
import { useI18n } from "./i18n";
import { cn } from "./utils";

import { useReveal } from "./gsap";
import { pill, PitchLines } from "./parts";

export function FinalCta() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} aria-labelledby="cta-title" className="shell py-20 lg:py-28">
      <div className="relative isolate overflow-hidden rounded-3xl bg-slate-950 px-6 py-14 text-center text-white shadow-xl sm:px-12 sm:py-20">
        <PitchLines className="text-white/10" />
        <h2 id="cta-title" className="text-4xl font-extrabold text-white sm:text-6xl">
          {t.cta.title}
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base text-slate-300 sm:text-lg">{t.cta.text}</p>
        <Button asChild className={cn(pill, "mt-8 h-12 px-8 text-base")}>
          <Link to="/login">
            {t.cta.button}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      </div>
    </section>
  );
}
