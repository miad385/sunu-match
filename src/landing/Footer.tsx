import { Link } from "react-router-dom";

import { useI18n } from "./i18n";

import { MotionToggle } from "./motion";

const linkClass = "inline-flex min-h-9 items-center rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground";

export function Footer() {
  const { lang, t } = useI18n();
  return (
    <footer className="border-t border-border bg-surface/60">
      <div className="shell grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
        <div>
          <p className="flex items-center gap-2.5 font-display text-lg font-extrabold">
            <span className="size-2.5 rounded-full bg-primary" aria-hidden />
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
          </ul>
        </nav>
      </div>
      <div className="border-t border-border">
        <p className="shell py-5 text-xs text-muted-foreground">{t.footer.rights}</p>
      </div>
    </footer>
  );
}
