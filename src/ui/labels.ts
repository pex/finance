import { TIGHT_YEARS } from "../engine/index.ts";
import type { Status } from "./model.ts";
import type { EXPENSE_CATEGORIES, Plan, REQUIRED_ASSUMPTIONS, TAX_RELIEF_TYPES, VOLATILITY_ASSUMPTIONS, VolatilityId, WITHDRAWAL_RULES } from "../schema.ts";

export const ASSUMPTION_LABELS: Record<(typeof REQUIRED_ASSUMPTIONS)[number] | (typeof VOLATILITY_ASSUMPTIONS)[number], string> = {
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
  "volatility-equity": "Schwankung Aktien",
  "volatility-bonds": "Schwankung Anleihen",
  "volatility-cash": "Schwankung Zins auf Konten",
  "volatility-property": "Schwankung Immobilie",
  "volatility-business": "Schwankung Firma",
  "volatility-inflation": "Schwankung Inflation",
};
export const assumptionLabel = (id: string) => (ASSUMPTION_LABELS as Record<string, string>)[id] ?? id;

const INFLATION_SOURCE = "Gemessen: Inflation in Deutschland 1960 bis 2025, Weltbank über FRED";
const OWN_ASSUMPTION = "Annahme der App, ohne Messung";

/** Sources of the defaults. The words "Gemessen" and "Annahme" decide how the app marks a value, also in plan files. */
export const VOLATILITY_SOURCES: Record<VolatilityId, string> = {
  "volatility-equity": "Gemessen: MSCI World in DM und Euro 1970 bis 2024, Renditedreieck von Scalable Capital",
  "volatility-bonds": OWN_ASSUMPTION,
  "volatility-cash": OWN_ASSUMPTION,
  "volatility-property": OWN_ASSUMPTION,
  "volatility-business": OWN_ASSUMPTION,
  "volatility-inflation": INFLATION_SOURCE,
};
export const PERSISTENCE_SOURCE = INFLATION_SOURCE;
export const CORRELATION_SOURCE = OWN_ASSUMPTION;

export const CATEGORY_LABELS: Record<(typeof EXPENSE_CATEGORIES)[number], string> = {
  housing: "Wohnen",
  food: "Lebensmittel",
  children: "Kinder",
  mobility: "Mobilität",
  insurance: "Versicherungen",
  leisure: "Freizeit und Urlaub",
  other: "Sonstiges",
};

export const RULE_LABELS: Record<(typeof WITHDRAWAL_RULES)[number], { name: string; detail: string }> = {
  need: { name: "Nach Bedarf", detail: "So viel, wie die Ausgaben im Plan erfordern." },
  fixed: { name: "Fest", detail: "Ein Anteil des Vermögens zu Rentenbeginn, danach jedes Jahr gleich viel Kaufkraft." },
  percentage: { name: "Prozentual", detail: "Jedes Jahr derselbe Anteil des aktuellen Vermögens. Der Alltag schwankt mit den Kursen." },
  dynamic: { name: "Dynamisch", detail: "Wie prozentual, aber von Jahr zu Jahr nur begrenzt mehr oder weniger." },
};

/** What is left after expenses and savings, with the place it goes to. */
export const SURPLUS_LABELS: Record<Plan["household"]["surplusTo"], string> = {
  account: "Bleibt übrig, aufs Konto",
  depot: "Bleibt übrig, ins Depot",
};

export const STATUS_LABELS: Record<Status, { name: string; explanation: string }> = {
  lasts: { name: "Trägt", explanation: `Das Ersparte reicht. Im Ruhestand decken Konten und Depots immer mindestens ${TIGHT_YEARS} weitere Jahre.` },
  tight: { name: "Wird knapp", explanation: `Das Ersparte reicht, aber Konten und Depots decken im Ruhestand irgendwann weniger als ${TIGHT_YEARS} weitere Jahre.` },
  runsOut: { name: "Reicht nicht", explanation: "Konten und Depots sind vor dem Ende des Plans aufgebraucht." },
};

export const TAX_RELIEF_LABELS: Record<(typeof TAX_RELIEF_TYPES)[number], string> = {
  workExpenses: "Werbungskosten",
  specialExpenses: "Sonderausgaben",
  taxCredit: "Steuerermäßigung",
};

export const SIMPLIFICATIONS = [
  "Ein Schritt je Jahr, nur Kredite werden monatlich gerechnet.",
  "Basisplan und Szenarien rechnen jedes Jahr mit derselben Rendite. Nur die Simulation lässt Renditen und Inflation schwanken.",
  "In der Simulation wächst das Geld in der Hälfte der Verläufe schneller als angenommen, in der anderen langsamer. Schlechte Aktienjahre folgen zufällig aufeinander, extreme Einbrüche sind eher zu selten.",
  "Die Schwankung der Aktien ist am MSCI World in Euro gemessen, also mit Wechselkursen. Einzelne Aktien und Länder schwanken meist stärker.",
  "Steuerrecht von heute, ohne Kirchensteuer. Steuererstattungen zählen schon in dem Jahr, für das sie gelten.",
  "Kindergeld oder Kinderfreibetrag, je nachdem, was günstiger ist. Alle Erwachsenen im Plan gelten als Eltern der Kinder, jedem Elternteil steht die Hälfte zu.",
  "Jede Person spart nur, was nach ihren eigenen Ausgaben übrig bleibt, höchstens die geplanten Sparraten.",
  "Entnommen wird erst vom Konto, dann aus den Depots. Haus und Firma zählen nur nach einem Verkauf.",
  "Eine Entnahmeregel gilt ab dem ersten vollen Jahr, in dem alle Erwachsenen in Rente sind, und zählt nach Steuern auf Verkäufe. Einmalige Zahlungen kommen zusätzlich aus dem Vermögen.",
  "Entnahmeregeln kürzen den Alltag nur bis zum Mindestbedarf. Mit einer Regel heißt „das Ersparte reicht“, dass dieser Mindestbedarf gedeckt ist.",
  "Einmalige Einnahmen sind steuerfrei, außer sie sind im Plan als Gehalt gekennzeichnet, etwa eine Tantieme.",
  "Gesetzliche Rente ab 63 mit Abschlägen, ohne Prüfung der Wartezeit.",
  "Tatsächliche Stände werden mit einem Plan verglichen, der alles gleichmäßig über das Jahr verteilt, auch einmalige Zahlungen.",
  "Das Erbe geht ganz an die überlebende Person, die Kinder erben nicht.",
];

/** Next to the app, only in the build. */
export const LICENSES_FILE = "lizenzen.txt";
