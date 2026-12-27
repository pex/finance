import type { EXPENSE_CATEGORIES, REQUIRED_ASSUMPTIONS } from "../schema.ts";

export const ASSUMPTION_LABELS: Record<(typeof REQUIRED_ASSUMPTIONS)[number], string> = {
  inflation: "Inflation",
  "return-equity": "Rendite Aktien",
  "return-bonds": "Rendite Anleihen",
  "return-cash": "Zins auf Konten",
  "return-property": "Wertentwicklung Immobilie",
  "return-business": "Wertentwicklung Firma",
  "wage-growth": "Gehaltssteigerung",
  "statutory-pension-growth": "Anpassung der gesetzlichen Rente",
  "tax-indexation": "Anpassung der Steuergrenzen",
  "base-interest-rate": "Basiszins für die Vorabpauschale",
  "statutory-health-rate-change": "Anstieg des Krankenkassenbeitrags",
};
export const assumptionLabel = (id: string) => (ASSUMPTION_LABELS as Record<string, string>)[id] ?? id;

export const CATEGORY_LABELS: Record<(typeof EXPENSE_CATEGORIES)[number], string> = {
  housing: "Wohnen",
  food: "Lebensmittel",
  children: "Kinder",
  mobility: "Mobilität",
  insurance: "Versicherungen",
  leisure: "Freizeit und Urlaub",
  other: "Sonstiges",
};

export const SIMPLIFICATIONS = [
  "Ein Schritt je Jahr, nur Kredite werden monatlich gerechnet.",
  "Jedes Jahr dieselbe Rendite. Schwankungen kommen mit der nächsten Ausbaustufe.",
  "Steuerrecht von heute, ohne Kirchensteuer, Kinderfreibetrag und Betreuungskosten.",
  "Entnommen wird erst vom Konto, dann aus den Depots. Haus und Firma zählen nur nach einem Verkauf.",
  "Gesetzliche Rente ab 63 mit Abschlägen, ohne Prüfung der Wartezeit.",
  "Das Erbe geht ganz an die überlebende Person, die Kinder erben nicht.",
];
