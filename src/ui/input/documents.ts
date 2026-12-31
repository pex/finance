/** Draft: four made-up documents stand in for what a model would read. {key|text} marks where a value was found. */
export interface Found {
  key: string;
  field: string;
  label: string;
  value?: number | string;
  text?: string;
  why?: string;
  ask?: string;
  options?: { value: number; text: string; note: string }[];
}
export interface Document {
  id: string;
  /** Entry of the plan that it fills. */
  entry: string;
  name: string;
  about: string;
  from: string;
  date: string;
  lines: (string | [string, string])[];
  found: Found[];
}

export const DOCUMENTS: Document[] = [
  {
    id: "pension", entry: "drv-robin", name: "Renteninformation", about: "Robin", from: "Muster-Rentenversicherung", date: "14. August 2026",
    lines: [
      ["Rente bei voller Erwerbsminderung", "{disability|1.100,00 €}"],
      ["Bisher erreichte Altersrente", "{earned|620,00 €}"],
      ["Altersrente bei gleichbleibenden Beiträgen", "{expected|1.800,00 €}"],
      "Steigen die Renten jedes Jahr um 1 Prozent, ergeben sich etwa 2.390 €, bei 2 Prozent etwa 3.180 €.",
    ],
    found: [
      { key: "expected", field: "expectedMonthlyAmount", label: "Rente im Monat", value: 1800, why: "In heutigen Euro, deshalb nicht 2.390 € oder 3.180 €." },
      { key: "earned", field: "earnedMonthlyAmount", label: "Davon schon erreicht", value: 620 },
      { key: "disability", field: "disabilityMonthlyAmount", label: "Bei Erwerbsminderung", value: 1100 },
    ],
  },
  {
    id: "salary", entry: "salary-robin", name: "Gehaltsabrechnung", about: "Robin", from: "Musterfirma", date: "November 2026",
    lines: [["Grundgehalt", "{salary|4.400,00 €}"], ["Weihnachtsgeld", "2.200,00 €"], ["Gesamtbrutto", "6.600,00 €"], "Das Weihnachtsgeld zahlen wir mit der Abrechnung für November aus."],
    found: [
      { key: "salary", field: "monthlyAmount", label: "Gehalt im Monat, brutto", ask: "Kommt das Weihnachtsgeld jedes Jahr?",
        options: [{ value: 4583, text: "Ja", note: "4.583 € im Monat" }, { value: 4400, text: "Nein", note: "4.400 € im Monat" }] },
    ],
  },
  {
    id: "loan", entry: "loan-house", name: "Kreditauszug", about: "Haus", from: "Musterbank", date: "30. Dezember 2026",
    lines: [["Restschuld", "{balance|290.000,00 €}"], ["Sollzins im Jahr", "{rate|2,10 %}"], ["Monatliche Rate", "{payment|1.400,00 €}"], ["Zins gebunden bis", "{fixed|30. Juni 2035}"]],
    found: [
      { key: "balance", field: "balance", label: "Restschuld", value: 290000 },
      { key: "rate", field: "rate", label: "Zins", value: 0.021, text: "2,1 %" },
      { key: "payment", field: "monthlyPayment", label: "Rate im Monat", value: 1400 },
      { key: "fixed", field: "fixedUntil", label: "Zins fest bis", value: "2035-06", text: "Juni 2035" },
    ],
  },
  {
    id: "depot", entry: "depot-kim", name: "Depotauszug", about: "Kim", from: "Musterdepot", date: "30. Dezember 2026",
    lines: [["Kurswert", "{value|70.000,00 €}"], ["Einstandswert", "{cost|52.000,00 €}"], ["Gewinn, nicht realisiert", "18.000,00 €"]],
    found: [
      { key: "value", field: "value", label: "Wert", value: 70000 },
      { key: "cost", field: "costBasis", label: "Dafür bezahlt", value: 52000, why: "Zählt für die Steuer beim Verkauf." },
    ],
  },
];
export const documentFor = (entry: string) => DOCUMENTS.find((d) => d.entry === entry);
