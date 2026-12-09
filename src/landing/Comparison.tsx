import { Check, Minus } from "lucide-react";
import { useRef } from "react";

import { useI18n } from "./i18n";

import { useReveal } from "./gsap";
import { SectionHeading } from "./parts";

export function Comparison() {
  const { t } = useI18n();
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  return (
    <section ref={root} aria-labelledby="compare-title" className="border-y border-border bg-surface">
      <div className="shell py-20 lg:py-28">
        <SectionHeading id="compare-title" eyebrow={t.compare.eyebrow} title={t.compare.title} />
        <div data-reveal className="panel-card mt-10 overflow-hidden rounded-3xl">
          <table className="w-full table-fixed text-left text-sm">
            <caption className="sr-only">{t.compare.caption}</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="w-[26%] p-4 font-semibold text-muted-foreground sm:p-5">
                  {t.compare.criterion}
                </th>
                <th scope="col" className="bg-primary/10 p-4 font-display text-base font-extrabold text-primary sm:p-5">
                  {t.compare.us}
                </th>
                <th scope="col" className="p-4 font-semibold text-muted-foreground sm:p-5">
                  {t.compare.them}
                </th>
              </tr>
            </thead>
            <tbody>
              {t.compare.rows.map((row) => (
                <tr key={row.label} className="border-b border-border last:border-b-0">
                  <th scope="row" className="p-4 align-top font-semibold text-foreground sm:p-5">
                    {row.label}
                  </th>
                  <td className="bg-primary/10 p-4 align-top text-foreground sm:p-5">
                    <Check className="mb-1 size-5 text-primary" aria-hidden />
                    <span className="sr-only">{t.compare.yes} : </span>
                    {row.us}
                  </td>
                  <td className="p-4 align-top text-muted-foreground sm:p-5">
                    <Minus className="mb-1 size-5" aria-hidden />
                    {row.them}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
