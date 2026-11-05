/**
 * Removes personal data before anything reaches the logs.
 * Rule-based, so it can miss unusual formats. A production system would add a dedicated PII detection
 * service, and this prototype's data is synthetic anyway.
 */
const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "EMAIL", re: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu },
  { name: "IBAN", re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g },
  { name: "CARD", re: /\b(?:\d[ -]?){13,19}\b/g },
  { name: "PHONE", re: /(?<![\w.])(?:\+|00)\d[\d\s()./-]{6,}\d(?![\w.])|(?<![\w.])0\d{2,4}[\s/-]\d[\d\s/-]{4,}\d(?![\w.])/g },
  // Names following a greeting, a sign-off or an introduction. Matching is case-sensitive so that the name
  // must be capitalised, so lead words list both cases. The separator also accepts a literal "\\n" because
  // structured model output is logged as JSON, where line breaks are escaped.
  {
    name: "NAME",
    re: /(?<=\b(?:[Dd]ear|[Hh]i|[Hh]ello|[Rr]egards,?|[Tt]hanks,?|[Tt]hank you,?|[Ss]incerely,?|[Cc]heers,?|[Bb]est,|[Mm]y name is|[Ii] am called|[Gg]rüße,?|[Gg]rüßen,?|[Gg]ruß,?|[Ss]ehr geehrter? (?:Herr|Frau)|[Hh]allo|[Ii]ch heiße|[Mm]ein Name ist)(?:[ \t\n]|\\n)+)(?:(?:Mr|Mrs|Ms|Dr|Herr|Frau)\.?[ \t]+)?\p{Lu}[\p{L}'-]+(?:[ \t]+\p{Lu}[\p{L}'-]+)?/gu,
  },
  // Street addresses in common European forms.
  {
    name: "ADDRESS",
    re: /\b[\p{Lu}][\p{L}-]*(?:straße|strasse|str\.|gasse|weg|allee|platz|street|road|avenue|lane)[ \t]+\d+[a-zA-Z]?\b/giu,
  },
  { name: "POSTCODE_CITY", re: /\b\d{5}[ \t]+\p{Lu}[\p{L}-]+/gu },
];

export function redact(text: string): { text: string; count: number } {
  let out = text;
  let count = 0;
  for (const { name, re } of PATTERNS) {
    out = out.replace(re, () => {
      count += 1;
      return `[${name}]`;
    });
  }
  return { text: out, count };
}
