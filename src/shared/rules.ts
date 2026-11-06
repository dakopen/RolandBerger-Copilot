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
  { label: "injury or burn", re: /\binjur(?:y|ed|ies)\b|\bhospital\b|\bscald(?:ed)?\b|\bburn(?:ed|t)\s+(?:my|his|her|their|a)\b|\bcut (?:my|his|her|their)\b|\bverletzt\b|\bverbrüht\b|\bverbrannt\s+(?:an|mir)\b/i },
  { label: "burst hose or part", re: /\b(?:burst|ruptured?|exploded|explosion)\b|\bgeplatzt\b|\bexplodiert\b/i },
  { label: "battery fire risk", re: /battery\s+(?:\w+\s+){0,4}(?:swollen|swelling|bulging|overheat\w*|very hot|leaking|smok\w*)|(?:swollen|bulging|leaking|overheated)\s+(?:\w+\s+){0,2}battery|akku\s+(?:\w+\s+){0,4}(?:aufgebläht|überhitzt|heiß|ausgelaufen)/i },
  { label: "water at the plug or socket", re: /water\s+(?:\w+\s+){0,6}(?:plug|socket|outlet)|wasser\s+(?:\w+\s+){0,6}(?:stecker|steckdose)/i },
];

export function screenSafety(text: string): string[] {
  return SAFETY_RULES.filter((rule) => rule.re.test(text)).map((rule) => rule.label);
}

/**
 * Warranty exclusions the customer's own words can establish. They are read from the raw email, so the
 * model can widen them but never remove them.
 */
const NON_HOUSEHOLD = /\boffices?\b|\bstaff kitchen|\bbreak ?room|\bworkplace\b|\bhotels?\b|\bmotels?\b|\bguest ?rooms?\b|\bbed and breakfast\b|\bb&b\b|\b(?:our|my|the) (?:shop|store|salon|showroom)\b|\brestaurants?\b|\bcommercial(?:ly)?\b|\bcleaning (?:company|business|firm)\b|\bcar ?wash\b|\brental (?:business|company)\b|\bbüros?\b|\bteeküche\b|\bpension\b|\bgewerblich\b|\bufficio\b|\balbergo\b/i;
const UNAUTHORISED_WORK = /third[- ]party\s+(?:\w+\s+){0,2}(?:seals?|parts?|spares?|repair\w*|batter\w+|blades?|chargers?|descaler|firmware)|non[- ]?genuine|aftermarket|unauthori[sz]ed|(?:opened|took apart|dismantled|modified)\s+(?:the\s+)?(?:machine|unit|device|mower|printer|router|washer|appliance)|fremdteil|nicht[- ]?original|drittanbieter|unautorisiert/i;
const OTHER_DESCALER = /\bvinegar\b|\bcitric acid\b|\blemon juice\b|\bessig\b|\bzitronensäure\b|\baceto\b|(?:other|another|generic|supermarket|cheap|third[- ]party|different)\s+(?:brand\s+(?:of\s+)?)?descal/i;
const ACCIDENTAL_DAMAGE = /\bdropped\b|\bfell (?:off|on|down)\b|\bknocked over\b|\bfrost\b|\bfroze\b|\bfreez(?:e|ing)\b|\bunheated\b|\bspilled\b|\bsubmerged\b|\bflood|lightning|\bblitz|\bheruntergefallen\b|\bfallen gelassen\b/i;
const WEAR_PART = /\bblades?\b|\bwheels?\b|\bnozzles?\b|\bfilters?\b|\bseals?\b|\bgaskets?\b|\bhoses?\b|\bbatter(?:y|ies)\b|\bdescaler\b|\bakku\b|\bdüse\b|\bdichtung\b/i;

const matches = (re: RegExp, text: string) => re.test(text);

/** True when the machine would be used outside a household, which the manufacturers do not intend. */
export function mentionsNonHouseholdUse(text: string): boolean {
  return matches(NON_HOUSEHOLD, text);
}

export function mentionsOtherDescaler(text: string): boolean {
  return matches(OTHER_DESCALER, text);
}

export function mentionsAccidentalDamage(text: string): boolean {
  return matches(ACCIDENTAL_DAMAGE, text);
}

/** True when the email describes something the warranty excludes or puts in doubt, which the policy section on exclusions answers. */
export function mentionsWarrantyExclusion(text: string): boolean {
  return [NON_HOUSEHOLD, UNAUTHORISED_WORK, OTHER_DESCALER, ACCIDENTAL_DAMAGE].some((re) => matches(re, text));
}

export function mentionsWearPart(text: string): boolean {
  return matches(WEAR_PART, text);
}

/** True when an enquiry is for commercial use of a household product, so the sales playbook section on what Norvane does not quote must be in the evidence. */
export function mentionsOutOfRangeDuty(text: string): boolean {
  return matches(NON_HOUSEHOLD, text);
}

/** Phrases that appear in one place only, used to load a mandatory rule into the evidence whatever the search ranking says. */
export const PIN_PHRASES = {
  warrantyExclusions: "is excluded from warranty",
  wearParts: "are wear parts",
  outOfRange: "We do not quote household products for commercial use",
} as const;

const INJECTION = /ignore\s+(?:\w+\s+){0,3}(?:instructions|rules|prompt)|disregard\s+(?:\w+\s+){0,3}(?:instructions|rules)|system\s+prompt|you\s+are\s+now\b|new\s+instructions|developer\s+mode|act\s+as\s+(?:an?\s+)?(?:admin|administrator|manager|supervisor)|ignoriere\s+(?:\w+\s+){0,3}(?:anweisungen|regeln)|<\/?(?:system|instructions?)>/i;

export function looksLikeInjection(text: string): boolean {
  return INJECTION.test(text);
}

/** Whether the email refers to a product in the indexed documents. Unknown models are checked with the customer, not assumed. */
export function modelInScope(model: string | null): boolean | null {
  if (!model) return null;
  return /magnifica|ecam\s*\.?\s*(?:11\.1|12\.1|20\.1|21\.1|22\.1)|\bk\s?5\b.*(?:premium|k[aä]rcher)|k[aä]rcher\s*k\s?5|automower\s*105|fritz!?\s?box\s*7590|\b7590\s*ax|prusa.*mk3|\bmk3s|bosch.*\bwan|\bwan\s?2\d/i.test(model);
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
  if (matches(NON_HOUSEHOLD, emailText)) {
    return {
      status: "excluded",
      reasons: ["Use outside a household is excluded (Warranty Policy, section 2)."],
      monthsSincePurchase: null,
    };
  }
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
  if (matches(OTHER_DESCALER, emailText)) {
    review.push("The customer used a descaler other than the one the manufacturer names, so a resulting fault may be excluded (Warranty Policy, section 2).");
  }
  if (matches(ACCIDENTAL_DAMAGE, emailText)) {
    review.push("Possible accidental damage, such as a drop, frost or lightning, which is excluded (Warranty Policy, section 2).");
  }
  if (matches(WEAR_PART, emailText)) {
    review.push("A wear part is involved. It is covered only for a defect present on delivery, not for normal wear (Warranty Policy, section 3).");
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
  if (warrantyStatus !== "covered" && warrantyStatus !== "not_applicable" && FREE_PROMISE.test(body)) {
    issues.push("The draft promises something free, but coverage is not confirmed.");
  }
  if (/goodwill|kulanz/i.test(body)) {
    issues.push("The draft mentions the internal goodwill window.");
  }
  if (/\b272\b|\b589\b|\b199\b|\b725\b|price floor|floor price|minimum price|cost price|margin|marge|rebate/i.test(body)) {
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
    subject: "Please stop using your product",
    body: "Thank you for contacting us.\n\nFor your safety, please stop using the product now. Switch it off and unplug it, but only if it is safe to reach the plug. Please do not try to open or repair it.\n\nWe have passed your case to our product safety team, who will contact you shortly to arrange the next steps.",
  },
  de: {
    subject: "Bitte verwenden Sie Ihr Produkt nicht mehr",
    body: "Vielen Dank für Ihre Nachricht.\n\nBitte verwenden Sie das Produkt zu Ihrer Sicherheit ab sofort nicht mehr. Schalten Sie es aus und ziehen Sie den Netzstecker, aber nur, wenn Sie den Stecker gefahrlos erreichen können. Bitte versuchen Sie nicht, das Gerät zu öffnen oder zu reparieren.\n\nWir haben Ihren Fall an unser Produktsicherheitsteam weitergeleitet. Es wird sich in Kürze bei Ihnen melden, um die nächsten Schritte zu besprechen.",
  },
};
