import { Link } from "react-router-dom";

import { useI18n } from "./i18n";

import { MotionToggle } from "./motion";

const linkClass = "inline-flex min-h-9 items-center rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground";

export function Footer() {
  const { lang, t } = useI18n();
  return (
    <footer className="border-t border-border bg-surface">
      <div className="shell grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
        <div>
          <p className="flex items-center gap-2.5 font-display text-lg font-extrabold text-foreground">
            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-black text-white" aria-hidden>S</span>
            SUNU MATCH
          </p>
          <p className="mt-3 text-sm text-muted-foreground">{t.footer.tagline}</p>
          <p className="mt-2 text-sm text-foreground">{t.footer.made}</p>
          <MotionToggle className="mt-5" />
        </div>
        <nav aria-label={t.footer.product}>
          <h2 className="font-sans text-sm font-semibold tracking-normal text-foreground">{t.footer.product}</h2>
          <ul className="mt-3 space-y-1">
            <li>
              <Link to="/#fonctionnalites" className={linkClass}>
                {t.nav.features}
              </Link>
            </li>
            <li>
              <Link to="/tarifs" className={linkClass}>
                {t.nav.pricing}
              </Link>
            </li>
            <li>
              <Link to="/roadmap" className={linkClass}>
                {t.nav.roadmap}
              </Link>
            </li>
            <li>
              <Link to="/login" className={linkClass}>
                {t.nav.login}
              </Link>
            </li>
            <li>
              <Link to="/rejoindre" className={linkClass}>
                {lang === "fr" ? "J’ai un code de match" : "I have a match code"}
              </Link>
            </li>
            <li>
              <Link to="/mentions-legales" className={linkClass}>{t.footer.legal}</Link>
            </li>
            <li>
              <Link to="/confidentialite" className={linkClass}>{t.footer.privacy}</Link>
            </li>
          </ul>
        </nav>
        <div>
          <h2 className="font-sans text-sm font-semibold tracking-normal text-foreground">
            {lang === "fr" ? "Transparence & version" : "Transparency & build"}
          </h2>
          <p className="mt-3 text-sm text-muted-foreground">
            {lang === "fr"
              ? "Tous les prix sont hors taxes (HT). Les métriques affichent leur indice de confiance."
              : "All prices exclude tax (excl. VAT). Metrics display their confidence level."}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Version PWA {import.meta.env.VITE_SUNU_BUILD}
          </p>
        </div>
      </div>
      <div className="border-t border-border">
        <p className="shell py-5 text-xs text-muted-foreground">{t.footer.rights}</p>
      </div>
    </footer>
  );
}
