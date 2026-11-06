import type { DocumentSummary } from "../shared/types";

export const DOC_TYPE_LABEL: Record<string, string> = {
  product_sheet: "Data sheet",
  manual: "Manual",
  safety: "Safety",
  policy: "Policy",
  procedure: "Procedure",
  price_list: "Price list",
  playbook: "Playbook",
  proposal: "Proposals",
  ticket: "Tickets",
  correspondence: "Correspondence",
  bulletin: "Bulletin",
  faq: "FAQ",
  case_study: "Case study",
  guide: "Guide",
};

export const VISIBILITY_LABEL: Record<DocumentSummary["visibility"], string> = {
  all: "All teams",
  sales: "Sales team only",
  service: "Service team only",
};

export const docTypeLabel = (type: string) => DOC_TYPE_LABEL[type] ?? type.replace(/_/g, " ");

/** Order of the groups in the library. Anything not listed comes after, alphabetically. */
export const PRODUCT_LINE_ORDER = ["Coffee machines", "Washing machines", "Pressure washers", "Robotic lawn mowers", "Routers and Wi-Fi", "3D printers", "Company-wide"];
