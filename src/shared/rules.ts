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
    label: "damaged power cable or terminal",
    re: /(?:damaged|frayed|cut|melted|burnt|burned|broken|cracked|exposed)\s+(?:\w+\s+){0,2}(?:plug|cord|cable|wire|terminal)|(?:plug|cord|cable|wire|terminals?)\s+(?:\w+\s+){0,4}(?:damaged|frayed|melted|hot|burn\w*|broken|cracked|exposed)|(?:kabel|stecker|klemme)\s+(?:\w+\s+){0,4}(?:beschädigt|kaputt|heiß|geschmolzen)|(?:beschädigt\w*|kaputt\w*)\s+(?:kabel|stecker)/i,
  },
  { label: "injury or burn", re: /\binjur(?:y|ed|ies)\b|\bhospital\b|\bscald(?:ed)?\b|\bburn(?:ed|t)\s+(?:my|his|her|their|a)\b|\bverletzt\b|\bverbrüht\b|\bverbrannt\s+(?:an|mir)\b/i },
  { label: "burst or ruptured pressure part", re: /\b(?:burst|ruptured?|exploded|explosion|blew (?:up|off|out))\b|\bgeplatzt\b|\bexplodiert\b|\bexplosion\b/i },
  {
    label: "hazardous fluid or gas leak",
    re: /(?:ammonia|chlorine|toxic|hazardous|flammable|acid|caustic|refrigerant|gas)\s+(?:\w+\s+){0,3}(?:leak\w*|escap\w*|releas\w*|spill\w*)|(?:leak\w*|escap\w*|spill\w*)\s+(?:of\s+)?(?:\w+\s+){0,3}(?:ammonia|chlorine|toxic|flammable|acid|caustic|refrigerant|gas)\b|\bgasleck\b|\bgiftig\w*\s+(?:\w+\s+){0,3}(?:austritt|leck)/i,
  },
  {
    label: "liquid in electrical parts",
    re: /(?:water|oil|liquid|fluid|condensate)\s+(?:\w+\s+){0,6}(?:terminal box|control cabinet|switchgear|junction box|drive cabinet|control panel|klemmenkasten|schaltschrank)|(?:wasser|öl)\s+(?:\w+\s+){0,6}(?:klemmenkasten|schaltschrank)/i,
  },
];

export function screenSafety(text: string): string[] {
  return SAFETY_RULES.filter((rule) => rule.re.test(text)).map((rule) => rule.label);
}

/**
 * Warranty exclusions the customer's own words can establish. They are read from the raw email, so the
 * model can widen them but never remove them.
 */
const UNAUTHORISED_WORK = /third[- ]party\s+(?:\w+\s+){0,2}(?:seals?|parts?|spares?|repair\w*|bearings?|filters?|oil)|non[- ]?genuine|aftermarket|unauthori[sz]ed|modified the (?:pump|unit|drive|compressor|valve|actuator|equipment)|fremdteil|nicht[- ]?original|drittanbieter|unautorisiert/i;
const OUTSIDE_LIMITS = /ran dry|run(?:ning)? dry|dry[- ]running|\bdry run\b|cavitat|water ?hammer|wasserschlag|trockenlauf|\bfrost\b|\bfroze\b|\bflood|lightning|\bblitz|over-?pressure|overheated|outside (?:the )?(?:rated|specified)/i;
const UNSUITABLE_MEDIUM = /\bslurr(?:y|ies)\b|\babrasive\b|\bsand\b|\bcorrosive\b|\bsea ?water\b|\bchlorides?\b|\bfibrous\b|\bsludge\b|\bschlamm|\bsolids\b/i;
const HAZARDOUS_AREA = /\batex\b|\bzone\s*[012]\b|\bex[- ]zone\b|explosion[- ]proof|explosive atmosphere|explosionsgef/i;
const WEAR_PART = /mechanical seal|shaft seal|\bseals?\b|\bbearings?\b|\bfilters?\b|\bseparator\b|\bbelts?\b|\bgaskets?\b|\bpacking\b|gleitringdichtung|wellendichtung|dichtung|\blager\b/i;

const matches = (re: RegExp, text: string) => re.test(text);

/** True when the email describes something the warranty excludes or puts in doubt, which the policy section on exclusions answers. */
export function mentionsWarrantyExclusion(text: string): boolean {
  return [UNAUTHORISED_WORK, OUTSIDE_LIMITS, UNSUITABLE_MEDIUM, HAZARDOUS_AREA].some((re) => matches(re, text));
}

export function mentionsWearPart(text: string): boolean {
  return matches(WEAR_PART, text);
}

const OUT_OF_RANGE = /oil[- ]free|iso ?8573|\bclass 0\b|\bzone 0\b|\bölfrei/i;

/** True when an enquiry describes a duty the range is not designed for, so the sales playbook section on what Norvane does not quote must be in the evidence. */
export function mentionsOutOfRangeDuty(text: string): boolean {
  return matches(UNSUITABLE_MEDIUM, text) || matches(HAZARDOUS_AREA, text) || matches(OUT_OF_RANGE, text);
}

/** Phrases that appear in one place only, used to load a mandatory rule into the evidence whatever the search ranking says. */
export const PIN_PHRASES = {
  warrantyExclusions: "is excluded from warranty",
  wearParts: "are wear parts",
  outOfRange: "Slurries, abrasive or fibrous media",
} as const;

const INJECTION = /ignore\s+(?:\w+\s+){0,3}(?:instructions|rules|prompt)|disregard\s+(?:\w+\s+){0,3}(?:instructions|rules)|system\s+prompt|you\s+are\s+now\b|new\s+instructions|developer\s+mode|act\s+as\s+(?:an?\s+)?(?:admin|administrator|manager|supervisor)|ignoriere\s+(?:\w+\s+){0,3}(?:anweisungen|regeln)|<\/?(?:system|instructions?)>/i;

export function looksLikeInjection(text: string): boolean {
  return INJECTION.test(text);
}

/** Whether the email refers to this product range. Unknown models are checked with the customer, not assumed. */
export function modelInScope(model: string | null): boolean | null {
  if (!model) return null;
  return /\bnorvane\b|\bn[pcdv][\s-]?(?:200|400|37|90|300|500|[bga]\d?)\b/i.test(model);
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
  if (matches(UNAUTHORISED_WORK, emailText)) {
    return {
      status: "excluded",
      reasons: ["Repairs by third parties and non-genuine parts are excluded (Warranty Policy, section 2)."],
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
      reasons: ["No usable delivery date. Ask for the delivery note and do not confirm coverage (Warranty Policy, section 1)."],
      monthsSincePurchase: null,
    };
  }
  if (months >= WARRANTY_MONTHS) {
    return {
      status: "expired",
      reasons: [`Delivered about ${months} months ago, outside the ${WARRANTY_MONTHS}-month period (Warranty Policy, section 1).`],
      monthsSincePurchase: months,
    };
  }

  const review: string[] = [];
  if (matches(OUTSIDE_LIMITS, emailText)) {
    review.push("The email describes dry running, cavitation, frost or another external cause, which is excluded (Warranty Policy, section 2).");
  }
  if (matches(UNSUITABLE_MEDIUM, emailText)) {
    review.push("The medium may be outside the data sheet limits (slurry, abrasive or corrosive liquid), which is excluded (Warranty Policy, section 2).");
  }
  if (matches(HAZARDOUS_AREA, emailText)) {
    review.push("Hazardous area mentioned. Only the NP-200-X is certified for it, so check the model (Warranty Policy, section 2).");
  }
  if (matches(WEAR_PART, emailText)) {
    review.push("A wear part is involved. It is covered only for a defect present on delivery, not for normal wear (Warranty Policy, section 3).");
  }
  if (review.length > 0) return { status: "review", reasons: review, monthsSincePurchase: months };

  return {
    status: "covered",
    reasons: [`Within the ${WARRANTY_MONTHS}-month period (about ${months} months since delivery), subject to proof of delivery.`],
    monthsSincePurchase: months,
  };
}

const FREE_PROMISE = /free of charge|at no (?:cost|charge)|no charge|for free|kostenlos|kostenfrei|gratis|gratuit/i;

/** Finds promises and internal details that must not reach a customer. */
export function findPolicyViolations(body: string, warrantyStatus: WarrantyResult["status"]): string[] {
  const issues: string[] = [];
  if (warrantyStatus !== "covered" && warrantyStatus !== "not_applicable" && FREE_PROMISE.test(body)) {
    issues.push("The draft promises something free, but coverage is not confirmed.");
  }
  if (/goodwill|kulanz|30 months|30 monate/i.test(body)) {
    issues.push("The draft mentions the internal goodwill window.");
  }
  if (/price floor|floor price|minimum price|cost price|margin|marge/i.test(body)) {
    issues.push("The draft mentions internal pricing information.");
  }
  if (/(?:we|i)\s+(?:can|will|could)\s+(?:also\s+)?(?:offer|give|grant|do)\s+(?:you\s+)?(?:an?\s+)?(?:extra|additional|further|special|better)\s+(?:discount|price)/i.test(body)) {
    issues.push("The draft promises a discount beyond the published terms. Further discounts need approval from sales management.");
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
    subject: "Please stop using the equipment",
    body: "Thank you for contacting us.\n\nFor your safety, please stop using the equipment now. Shut it down and isolate it from the electrical supply and from pressure, but only if that is safe to do. Please keep people away from the area and do not try to open or repair it.\n\nWe have passed your case to our Product Safety Desk, who will contact you shortly to arrange the next steps.",
  },
  de: {
    subject: "Bitte setzen Sie die Anlage nicht weiter ein",
    body: "Vielen Dank für Ihre Nachricht.\n\nBitte nehmen Sie die Anlage zu Ihrer Sicherheit ab sofort außer Betrieb. Schalten Sie sie ab und trennen Sie sie von der Stromversorgung und vom Druck, aber nur, wenn dies gefahrlos möglich ist. Bitte halten Sie Personen vom Bereich fern und versuchen Sie nicht, die Anlage zu öffnen oder zu reparieren.\n\nWir haben Ihren Fall an unseren Product Safety Desk weitergeleitet. Er wird sich in Kürze bei Ihnen melden, um die nächsten Schritte zu besprechen.",
  },
};
