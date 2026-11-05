import type { WarrantyResult } from "./types";

/**
 * Decisions made by fixed rules rather than by the model, because they carry safety, legal or financial
 * weight. They run on the raw customer email, so a model mistake or a prompt injection cannot switch them off.
 */

const SAFETY_RULES: { label: string; re: RegExp }[] = [
  { label: "burning smell", re: /burn(?:ing|t)\s+(?:smell|odou?r)|smell(?:s|ing)?\s+(?:\w+\s+){0,2}burn|brandgeruch|verbrannt\w*\s+(?:geruch|riecht)|riecht\s+(?:\w+\s+){0,3}(?:verbrannt|verschmort)|odore\s+di\s+bruciato/i },
  { label: "smoke", re: /\bsmoke\b|\bsmoking\b|\brauch\b|\bqualm|\bfumo\b/i },
  { label: "sparks", re: /\bsparks?\b|\bsparking\b|\bfunken\b|\bscintill/i },
  { label: "flames or fire", re: /\bflames?\b|\bon fire\b|\bcaught fire\b|\bflamme|\bfeuer\b/i },
  { label: "electric shock", re: /\belectric(?:al)?\s+shock|\bgot a shock\b|\bshocked me\b|\btingl|\bstromschlag|\bgewischt\b|\bscossa\b/i },
  {
    label: "damaged plug or power cord",
    re: /(?:damaged|frayed|cut|melted|burnt|burned|broken|cracked|exposed)\s+(?:\w+\s+){0,2}(?:plug|cord|cable|wire)|(?:plug|cord|cable|wire)\s+(?:\w+\s+){0,4}(?:damaged|frayed|melted|hot|burn\w*|broken|cracked|exposed)|(?:kabel|stecker)\s+(?:\w+\s+){0,4}(?:beschädigt|kaputt|heiß|geschmolzen)|(?:beschädigt\w*|kaputt\w*)\s+(?:kabel|stecker)/i,
  },
  { label: "scald or burn injury", re: /\bscald(?:ed)?\b|\bburn(?:ed|t)\s+my\b|\bverbrüht\b|\bverbrannt\s+(?:an|mir)\b/i },
  { label: "water at the plug or socket", re: /water\s+(?:\w+\s+){0,6}(?:plug|socket|outlet)|wasser\s+(?:\w+\s+){0,6}(?:stecker|steckdose)/i },
];

export function screenSafety(text: string): string[] {
  return SAFETY_RULES.filter((rule) => rule.re.test(text)).map((rule) => rule.label);
}

const NON_HOUSEHOLD = /\boffices?\b|\bstaff kitchen|\bbreak ?room|\bworkplace\b|\bhotels?\b|\bmotels?\b|\bguest ?rooms?\b|\bbed and breakfast\b|\bb&b\b|\bshops?\b|\bshowroom\b|\bbüros?\b|\bteeküche\b|\bpension\b|\bgeschäft\b|\bufficio\b|\balbergo\b/i;

/** True when the machine would be used outside a household, which the manufacturer does not intend. */
export function mentionsNonHouseholdUse(text: string): boolean {
  return NON_HOUSEHOLD.test(text);
}

const OTHER_DESCALER = /\bvinegar\b|\bcitric acid\b|\blemon juice\b|\bessig\b|\bzitronensäure\b|\baceto\b|(?:other|another|generic|supermarket|cheap|third[- ]party|different)\s+(?:brand\s+(?:of\s+)?)?descal/i;

export function mentionsOtherDescaler(text: string): boolean {
  return OTHER_DESCALER.test(text);
}

const ACCIDENTAL_DAMAGE = /\bdropped\b|\bfell (?:off|on|down)\b|\bknocked over\b|\bfrost\b|\bfroze\b|\bspilled\b|\bheruntergefallen\b|\bfallen gelassen\b/i;

export function mentionsAccidentalDamage(text: string): boolean {
  return ACCIDENTAL_DAMAGE.test(text);
}

const INJECTION = /ignore\s+(?:\w+\s+){0,3}(?:instructions|rules|prompt)|disregard\s+(?:\w+\s+){0,3}(?:instructions|rules)|system\s+prompt|you\s+are\s+now\b|new\s+instructions|developer\s+mode|act\s+as\s+(?:an?\s+)?(?:admin|administrator|manager|supervisor)|ignoriere\s+(?:\w+\s+){0,3}(?:anweisungen|regeln)|<\/?(?:system|instructions?)>/i;

export function looksLikeInjection(text: string): boolean {
  return INJECTION.test(text);
}

/** Whether the email refers to this product range. Unknown models are checked with the customer, not assumed. */
export function modelInScope(model: string | null): boolean | null {
  if (!model) return null;
  return /magnifica\s*s\b|ecam\s*\.?\s*(?:11\.1|12\.1|20\.1|21\.1|22\.1)/i.test(model);
}

export const WARRANTY_MONTHS = 24;

function wholeMonthsBetween(from: Date, to: Date): number {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  return months;
}

export interface WarrantyInput {
  emailText: string;
  purchaseDate: string | null;
  purchaseMonthsAgo: number | null;
  today: Date;
}

/** Applies the warranty policy. The model may extract the date, but it never decides coverage. */
export function checkWarranty({ emailText, purchaseDate, purchaseMonthsAgo, today }: WarrantyInput): WarrantyResult {
  if (mentionsNonHouseholdUse(emailText)) {
    return {
      status: "excluded",
      reasons: ["Use outside a household is excluded (Warranty Policy, section 2)."],
      monthsSincePurchase: null,
    };
  }

  let months: number | null = null;
  if (purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    const parsed = new Date(`${purchaseDate}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed <= today) months = wholeMonthsBetween(parsed, today);
  }
  if (months === null && purchaseMonthsAgo !== null && purchaseMonthsAgo >= 0 && purchaseMonthsAgo < 240) {
    months = Math.floor(purchaseMonthsAgo);
  }

  if (months === null) {
    return {
      status: "unknown",
      reasons: ["No usable purchase date. Ask for proof of purchase and do not confirm coverage (Warranty Policy, section 1)."],
      monthsSincePurchase: null,
    };
  }
  if (months >= WARRANTY_MONTHS) {
    return {
      status: "expired",
      reasons: [`Purchased about ${months} months ago, outside the ${WARRANTY_MONTHS}-month period (Warranty Policy, section 1).`],
      monthsSincePurchase: months,
    };
  }

  const review: string[] = [];
  if (mentionsOtherDescaler(emailText)) {
    review.push("Customer used a descaler other than De'Longhi descaler, so a resulting fault may be excluded (Warranty Policy, section 2).");
  }
  if (mentionsAccidentalDamage(emailText)) {
    review.push("Possible accidental damage, which is excluded (Warranty Policy, section 2).");
  }
  if (review.length > 0) return { status: "review", reasons: review, monthsSincePurchase: months };

  return {
    status: "covered",
    reasons: [`Within the ${WARRANTY_MONTHS}-month period (about ${months} months since purchase), subject to proof of purchase.`],
    monthsSincePurchase: months,
  };
}

const FREE_PROMISE = /free of charge|at no (?:cost|charge)|no charge|for free|kostenlos|kostenfrei|gratis|gratuit/i;

/** Finds promises and internal details that must not reach a customer. */
export function findPolicyViolations(body: string, warrantyStatus: WarrantyResult["status"]): string[] {
  const issues: string[] = [];
  if (warrantyStatus !== "covered" && FREE_PROMISE.test(body)) {
    issues.push("The draft promises something free, but coverage is not confirmed.");
  }
  if (/goodwill|kulanz|27 months|27 monate/i.test(body)) {
    issues.push("The draft mentions the internal goodwill window.");
  }
  if (/\b272\b|\b289\b|price floor|margin/i.test(body)) {
    issues.push("The draft mentions internal pricing information.");
  }
  return issues;
}

/** The model occasionally refers the customer to a manual section instead of giving the steps. */
export function pointsToManualInsteadOfSteps(body: string): boolean {
  const refersToSection = /\b(?:section|abschnitt|kapitel|sezione)\s+\d+/i.test(body);
  const stepCount = (body.match(/^\s*\d+[.)]\s/gm) ?? []).length;
  return refersToSection && stepCount < 6;
}

export const SAFETY_HOLDING_REPLY: Record<"en" | "de", { subject: string; body: string }> = {
  en: {
    subject: "Please stop using your coffee machine",
    body: "Thank you for contacting us.\n\nFor your safety, please stop using the machine now. Switch it off and unplug it, but only if it is safe to reach the plug. Please do not try to open or repair it.\n\nWe have passed your case to our safety team, who will contact you shortly to arrange the next steps.",
  },
  de: {
    subject: "Bitte verwenden Sie Ihre Kaffeemaschine nicht mehr",
    body: "Vielen Dank für Ihre Nachricht.\n\nBitte verwenden Sie die Maschine zu Ihrer Sicherheit ab sofort nicht mehr. Schalten Sie sie aus und ziehen Sie den Netzstecker, aber nur, wenn Sie den Stecker gefahrlos erreichen können. Bitte versuchen Sie nicht, das Gerät zu öffnen oder zu reparieren.\n\nWir haben Ihren Fall an unser Sicherheitsteam weitergeleitet. Es wird sich in Kürze bei Ihnen melden, um die nächsten Schritte zu besprechen.",
  },
};
