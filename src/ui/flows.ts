import type { Row } from "../engine/index.ts";
import type { ExpenseCategory, Plan } from "../schema.ts";
import { CATEGORY_LABELS, SURPLUS_LABELS } from "./labels.ts";

export interface FlowItem {
  name: string;
  /** Per month, in today's euros. */
  value: number;
  color: string;
  /** Group on the page "Annahmen" that explains the amount. */
  target: string;
}
export interface FlowGroup {
  name: string;
  value: number;
  color: string;
  items: FlowItem[];
}
export interface MoneyFlows {
  sources: FlowItem[];
  uses: FlowGroup[];
  total: number;
}

const BLUE = "#1558B0";
const LIGHT = "#84B4E3";
const GREEN = "#5E9C76";
const YELLOW = "#F5B62E";
const RED = "#C4451C";
const GREY = "#8494A7";
const PURPLE = "#8E7CC3";
/** Smaller amounts per month are rounding noise. */
const MINIMUM = 1;

/** Where the money of a year comes from and where it goes. Both sides add up to the same total. */
export function moneyFlows(row: Row, surplusTo: Plan["household"]["surplusTo"]): MoneyFlows {
  const item = (name: string, yearly: number, color: string, target: string): FlowItem => ({ name, value: yearly / 12, color, target });
  const shown = (items: FlowItem[]) => items.filter((x) => x.value >= MINIMUM);
  const sum = (items: { value: number }[]) => items.reduce((s, x) => s + x.value, 0);

  const sources = [
    item("Gehalt", row.employment, BLUE, "salary"),
    item("Weitere Einnahmen", row.otherIncome, LIGHT, "other-income"),
    item("Gesetzliche Rente", row.statutoryPension, BLUE, "statutory-pension"),
    item("Rentenverträge", row.privatePension, GREEN, "contracts"),
    item("Berufsunfähigkeitsrente", row.disabilityBenefit, LIGHT, "contracts"),
    item("Aus dem Vermögen", row.withdrawals + row.withdrawalTax, YELLOW, "accounts"),
    item("Nicht gedeckt", row.shortfall, RED, "accounts"),
  ];
  const spent = (category: ExpenseCategory, color: string) => item(CATEGORY_LABELS[category], row.spending[category], color, `expenses-${category}`);
  const uses = [
    {
      name: "Steuern und Abgaben", color: GREY, items: [
        item("Steuern", row.incomeTax + row.capitalTax, GREY, "taxes"),
        item("Erbschaftsteuer", row.inheritanceTax, GREY, "taxes"),
        item("Krankenversicherung", row.health, GREY, "health"),
        item("Sozialversicherung", row.socialInsurance, GREY, "salary"),
      ],
    },
    {
      name: "Wohnen und Kredite", color: RED, items: [
        spent("housing", RED),
        item("Kreditraten", row.debtService, RED, "loans"),
        item("Restschuld nach Verkauf", Math.max(0, -row.proceeds), RED, "loans"),
      ],
    },
    {
      name: "Alltag", color: LIGHT, items: [
        ...(["food", "mobility", "insurance", "leisure", "other"] as const).map((c) => spent(c, LIGHT)),
        item("Einmalige Ausgaben", row.spending.oneOff, LIGHT, "one-off-expenses"),
      ],
    },
    { name: "Kinder", color: PURPLE, items: [spent("children", PURPLE)] },
    {
      name: "Vorsorge und Sparen", color: GREEN, items: [
        item("Rentenverträge", row.pensionContributions, GREEN, "contracts"),
        item("Sparen für die Kinder", row.childSavings, GREEN, "accounts"),
        item("Eigenes Sparen", row.savings - row.childSavings, GREEN, "accounts"),
      ],
    },
  ];
  // What is left over is saved as well. The engine puts it into the account or the depot.
  const rest = sum(sources) - uses.reduce((s, g) => s + sum(g.items), 0);
  uses.at(-1)!.items.push({ name: SURPLUS_LABELS[surplusTo], value: rest, color: "#2F6B49", target: "withdrawal" });

  const groups = uses.map((g) => ({ ...g, items: shown(g.items) })).map((g) => ({ ...g, value: sum(g.items) })).filter((g) => g.items.length > 0);
  return { sources: shown(sources), uses: groups, total: sum(shown(sources)) };
}
