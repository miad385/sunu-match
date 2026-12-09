import { Link } from "react-router-dom";
import { Menu } from "lucide-react";
import { useState } from "react";

import { Button } from "./button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./sheet";
import { useI18n, type Lang } from "./i18n";
import { useApp } from "../store";
import { cn } from "./utils";

import { pill, Segmented } from "./parts";

function NavLinks({ className, onNavigate }: { className: string; onNavigate?: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <Link to="/#fonctionnalites" className={className} onClick={onNavigate}>
        {t.nav.features}
      </Link>
      <Link to="/#pour-qui" className={className} onClick={onNavigate}>
        {t.nav.roles}
      </Link>
      <Link to="/#comment-ca-marche" className={className} onClick={onNavigate}>
        {t.nav.how}
      </Link>
      <Link to="/tarifs" className={className} onClick={onNavigate}>
        {t.nav.pricing}
      </Link>
      <Link to="/roadmap" className={className} onClick={onNavigate}>
        {t.nav.roadmap}
      </Link>
    </>
  );
}

function LangSwitch() {
  const { t, lang, setLang } = useI18n();
  return (
    <Segmented<Lang>
      label={t.common.language}
      value={lang}
      onChange={setLang}
      options={[
        { value: "fr", label: "FR" },
        { value: "en", label: "EN" },
      ]}
    />
  );
}

export function Header() {
  const { t, lang } = useI18n();
  const user = useApp((state) => state.session?.user);
  const spaceLabel = lang === "en" ? "My space" : "Mon espace";
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-white/95 backdrop-blur-md">
      <div className="shell flex h-16 items-center gap-3">
        <Link to="/" className="flex shrink-0 items-center gap-2.5 rounded-full font-display text-lg font-extrabold tracking-tight text-foreground">
          <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-black text-white" aria-hidden>S</span>
          SUNU MATCH
        </Link>

        <nav aria-label={t.nav.main} className="ml-6 hidden items-center gap-6 lg:flex">
          <NavLinks className="rounded-sm text-sm font-medium text-muted-foreground transition-colors hover:text-foreground" />
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <LangSwitch />
          <Button asChild variant="ghost" className={cn(pill, "hidden px-4 lg:inline-flex")}>
            {user ? <Link to="/">{spaceLabel}</Link> : <Link to="/login">{t.nav.login}</Link>}
          </Button>
          <Button asChild className={cn(pill, "hidden sm:inline-flex")}>
            <Link to={user ? "/match/nouveau" : "/login"}>{t.nav.cta}</Link>
          </Button>

          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="size-11 rounded-full lg:hidden" aria-label={t.nav.menu}>
                <Menu className="size-5" aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[85vw] max-w-sm border-border bg-white sunumatch-landing">
              <SheetHeader>
                <SheetTitle className="text-left font-display text-xl">{t.nav.menuTitle}</SheetTitle>
              </SheetHeader>
              <nav aria-label={t.nav.main} className="mt-6 flex flex-col px-4">
                <NavLinks
                  onNavigate={close}
                  className="flex min-h-12 items-center rounded-lg border-b border-border text-base font-medium text-foreground"
                />
              </nav>
              <div className="mt-6 flex flex-col gap-3 px-4">
                <Button asChild variant="outline" className={cn(pill, "bg-transparent")}>
                  <Link to={user ? "/" : "/login"} onClick={close}>
                    {user ? spaceLabel : t.nav.login}
                  </Link>
                </Button>
                <Button asChild className={pill}>
                  <Link to={user ? "/match/nouveau" : "/login"} onClick={close}>
                    {t.nav.cta}
                  </Link>
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
