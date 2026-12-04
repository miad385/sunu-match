// Single source of truth for prices. Every amount is excluding tax (HT).
export type Zone = "africa" | "intl";
export type Billing = "monthly" | "annual";
export type PlanId = "decouverte" | "pass" | "equipe" | "club" | "ligue";
export type PlanKind = "free" | "perMatch" | "subscription" | "quote";

export type Plan = {
  id: PlanId;
  kind: PlanKind;
  /** Monthly price (per match for the pass, starting price for quotes), excluding tax. */
  price: Record<Zone, number>;
  featured?: boolean;
};

export const ANNUAL_DISCOUNT = 0.2;

export const PLANS: Plan[] = [
  { id: "decouverte", kind: "free", price: { africa: 0, intl: 0 } },
  { id: "pass", kind: "perMatch", price: { africa: 1500, intl: 4 } },
  { id: "equipe", kind: "subscription", price: { africa: 14900, intl: 29 } },
  { id: "club", kind: "subscription", price: { africa: 39900, intl: 79 }, featured: true },
  { id: "ligue", kind: "quote", price: { africa: 150000, intl: 290 } },
];

export function getPlan(id: PlanId): Plan {
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) throw new Error(`Unknown plan: ${id}`);
  return plan;
}

/** Price shown per month (or per match). Only subscriptions get the annual discount. */
export function planAmount(plan: Plan, zone: Zone, billing: Billing): number {
  const base = plan.price[zone];
  if (plan.kind !== "subscription" || billing === "monthly") return base;
  return Math.round(base * (1 - ANNUAL_DISCOUNT) * 100) / 100;
}

/** Total billed once a year for a subscription paid annually. */
export function annualTotal(plan: Plan, zone: Zone): number {
  return Math.round(planAmount(plan, zone, "annual") * 12 * 100) / 100;
}

const NBSP = "\u00a0";

// Hand-rolled so server and browser render the exact same characters (Intl output differs between runtimes).
export function formatAmount(amount: number, zone: Zone, lang: "fr" | "en"): string {
  const hasCents = !Number.isInteger(amount);
  const [whole = "0", cents] = (hasCents ? amount.toFixed(2) : String(amount)).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, lang === "fr" ? NBSP : ",");
  const number = cents ? `${grouped}${lang === "fr" ? "," : "."}${cents}` : grouped;
  if (zone === "africa") return `${number}${NBSP}FCFA`;
  return lang === "fr" ? `${number}${NBSP}€` : `€${number}`;
}
