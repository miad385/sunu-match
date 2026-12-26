import type { ReactNode } from "react";

import { useI18n } from "./i18n";
import type { Zone } from "./pricing";
import { cn } from "./utils";

/** Shared pill sizing for every call-to-action (44px tap target). */
export const pill = "h-11 rounded-full px-6 text-sm font-semibold";

export function SectionHeading({
  eyebrow,
  title,
  intro,
  id,
  className,
}: {
  eyebrow: string;
  title: string;
  intro?: string;
  id?: string;
  className?: string;
}) {
  return (
    <div data-reveal className={cn("max-w-2xl", className)}>
      <p className="text-sm font-semibold uppercase tracking-widest text-primary">{eyebrow}</p>
      <h2 id={id} className="mt-3 text-3xl font-extrabold leading-tight sm:text-4xl lg:text-5xl">
        {title}
      </h2>
      {intro ? <p className="mt-4 text-base text-muted-foreground sm:text-lg">{intro}</p> : null}
    </div>
  );
}

/** Thin pitch markings used as a watermark behind sections. */
export function PitchLines({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1200 600"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className={cn("pointer-events-none absolute inset-0 -z-10 size-full text-foreground/5", className)}
    >
      <rect x="40" y="40" width="1120" height="520" />
      <path d="M600 40v520" />
      <circle cx="600" cy="300" r="90" />
      <rect x="40" y="170" width="150" height="260" />
      <rect x="1010" y="170" width="150" height="260" />
      <rect x="40" y="240" width="55" height="120" />
      <rect x="1105" y="240" width="55" height="120" />
    </svg>
  );
}

type SegmentOption<T extends string> = { value: T; label: string };

/** Two-or-more option switch, announced as a group of toggle buttons. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex rounded-full border border-border bg-surface p-1", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "min-h-9 rounded-full px-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm",
            option.value === value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ZoneSwitch({ className }: { className?: string }) {
  const { t, zone, setZone } = useI18n();
  const options: SegmentOption<Zone>[] = [
    { value: "africa", label: t.common.zoneAfrica },
    { value: "intl", label: t.common.zoneIntl },
  ];
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <Segmented label={t.common.zone} value={zone} options={options} onChange={setZone} />
      <span className="rounded-full border border-gold/40 px-3 py-1 text-xs font-semibold text-gold">
        {t.common.priceNote}
      </span>
    </div>
  );
}

export type Version = "alpha" | "beta" | "v1";

const versionStyle: Record<Version, string> = {
  alpha: "border-primary/50 text-primary",
  beta: "border-gold/50 text-gold",
  v1: "border-foreground/30 text-foreground",
};

export function VersionBadge({ version }: { version: Version }) {
  const { t } = useI18n();
  return (
    <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", versionStyle[version])}>
      {t.common.versions[version]}
    </span>
  );
}

export function LiveBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-live bg-live/20 px-3 py-1 text-xs font-bold tracking-wider text-foreground">
      <span className="live-dot size-2 text-live" aria-hidden />
      {children}
    </span>
  );
}
