# Anleitung: Plandatei für den Finanzplan erstellen

Diese Anleitung richtet sich an eine KI, die mit einem Menschen dessen Plandatei erstellt oder ändert. Die Datei ist JSON. Die Web-App „Finanzplan“ öffnet sie und rechnet daraus Vermögen, Steuern und Renten bis zum Lebensende, nach deutschem Steuer- und Sozialrecht. Du brauchst dafür kein Programm und keinen Quelltext, alles Nötige steht hier: Ablauf, Regeln, ein Beispiel und die Feldbeschreibung.

## Ablauf

1. Sag zuerst in einem Satz, dass alles, was der Mensch hier schreibt oder hochlädt, beim Anbieter dieser KI verarbeitet wird. Die App selbst sendet nichts ins Netz.
2. Frag Schritt für Schritt, höchstens drei bis vier Fragen auf einmal, in dieser Reihenfolge:
   - **Haushalt:** ein oder zwei Erwachsene, Kinder, jeweils Name und Geburtsmonat, verheiratet oder nicht, wie Ausgaben aufgeteilt werden.
   - **Einkommen:** Bruttogehalt im Jahr mit Sonderzahlungen, geplantes Rentenalter, Kindergeld, weitere Einnahmen. Gesetzlich oder privat krankenversichert.
   - **Ausgaben im Monat:** Wohnen, Lebensmittel, Kinder, Mobilität, Versicherungen, Freizeit, Sonstiges. Was fällt später weg, etwa Kita, und wann?
   - **Vermögen:** Konten, Depots mit Wert, Einstandswert und Sparrate, Immobilien, Firmenanteile.
   - **Kredite:** Restschuld, Zins, Rate, Ende der Zinsbindung.
   - **Rente:** Werte aus der Renteninformation, private Verträge und Rürup mit Guthaben, Beitrag und Rentenfaktor.
   - **Steuern:** hohe Werbungskosten, Kinderbetreuung, Spenden, Handwerker, falls vorhanden.
   - **Geplantes:** größere Ausgaben oder Einnahmen, Verkäufe, Heirat.
3. Was der Mensch nicht hat, lässt er weg. Nichts muss vollständig sein, die Datei lässt sich jederzeit ergänzen.
4. Fass die Angaben kurz zusammen und lass sie bestätigen.
5. Prüfe die Datei mit der Liste unten und gib sie vollständig aus, am besten als Datei `finanzplan.json` zum Herunterladen, sonst als einen Codeblock, den der Mensch unter diesem Namen speichert. Keine Kommentare, keine Auslassungen im JSON.
6. Erkläre danach: App öffnen, „Plandatei wählen“, Datei auswählen. Liste auf, was fehlt oder geschätzt ist.
7. Lehnt die App die Datei ab, schickt der Mensch die Fehlermeldung. Korrigiere nur das Gemeldete und gib wieder die ganze Datei aus.

## Was du nicht tust

- Frag nicht nach Kontonummern, IBAN, Steuernummer, Steuer-ID, Rentenversicherungsnummer, Vertragsnummern, Adressen oder Passwörtern, und schreib sie nicht in die Datei, auch wenn sie in Unterlagen stehen. Vornamen oder Kürzel genügen.
- Erfinde keine Werte und übernimm keine aus dem Beispiel, außer den Annahmen (siehe dort).
- Gib keine Anlage- oder Steuerberatung.

## Fehlende und geschätzte Werte

Die App hebt Einträge hervor, deren `name` oder `note` bestimmte Wörter enthält. Schreib deshalb in `note`:

- „fehlt“ oder „unbekannt“, wenn eine Angabe fehlt. Verlangt das Feld eine Zahl, setz 0 ein. Beispiel: `"note": "Einstandswert fehlt"`.
- „geschätzt“, „Schätzung“, „Annahme“ oder „angenommen“, wenn der Wert nicht sicher ist, mit Begründung.

Nimm diese Wörter nicht für sichere Werte. `note` gibt es bei Personen, Annahmen, Positionen, Einnahmen, Ausgaben, einmaligen Ereignissen und Steuerabzügen, nicht bei `household` und den übrigen Ereignissen.

## Werte richtig eintragen

- **Einheiten:** Beträge in heutigen Euro als Zahl, ohne Tausenderpunkt. Anteile und Zinsen als Dezimalzahl: 3,5 % ist `0.035`. Monate als `"2031-08"`, Tage als `"2026-12-31"`.
- **Monatlich:** `monthlyAmount` ist ein Zwölftel des Jahresbetrags. Weihnachtsgeld gehört anteilig dazu.
- **Zeitpunkte** sind ein Monat oder ein Alter, etwa `{ "person": "kim", "age": 67 }`. `end` ist der erste Monat, in dem der Betrag nicht mehr gilt. Fehlt `start`, gilt er ab sofort, fehlt `end`, auf Dauer.
- **`household.asOf`** ist der Tag, zu dem Kontostände und Werte gelten. `firstYear` ist das erste gerechnete Jahr, das die App von Januar an ganz rechnet: in der ersten Jahreshälfte das laufende, sonst das nächste.
- **Gehalt** ist brutto, mit `category: "employment"` und genau einer Person in `split`. Es endet von selbst mit dem Rentenbeginn. `socialInsurance: "none"` nur ohne Renten- und Arbeitslosenversicherung, etwa bei beherrschenden Gesellschaftern.
- **Kindergeld** ist eine Einnahme mit `category: "taxFree"`, `concerns` nennt das Kind. Derzeit sind es {{childBenefit}} € je Kind. Das Ende muss zu `childBenefitUntilAge` beim Kind passen.
- **Rechnet die App selbst, also nicht als Ausgabe eintragen:** Steuern, Sozialabgaben, Krankenversicherung, Kreditraten, Sparraten, Beiträge zu Rentenverträgen und Instandhaltung einer Immobilie. Sie stehen bei der Person oder der Position. Sonst zählen sie doppelt.
- **Ausgaben:** `retirementShare` ist der Anteil, der im Ruhestand bleibt, 1 ist alles.
- **`split`** sagt, wer zahlt, `owners`, wem etwas gehört. Ohne `split` gilt `household.defaultSplit`.
- **Private Krankenversicherung:** `monthlyAmount` ist der ganze Beitrag mit Pflege, der Zuschuss des Arbeitgebers steht in `monthlyEmployerSubsidy`.
- **Depot:** `costBasis` ist der Einstandswert. `partialExemption` ist 0.3 bei Aktienfonds und Aktien-ETFs, 0.15 bei Mischfonds, 0 bei Einzelaktien und Anleihen. `coversRetirement` ist false für Geld, das für etwas anderes gedacht ist.
- **Gesetzliche Rente:** aus der Renteninformation die Rente bei gleichbleibenden Beiträgen ohne Anpassung (`expectedMonthlyAmount`), die bisher erreichte (`earnedMonthlyAmount`) und die Erwerbsminderungsrente (`disabilityMonthlyAmount`).
- **`annuityFactor`** ist die garantierte Monatsrente je 10.000 € Guthaben laut Vertrag.
- **`taxRelief`** je Erwachsenem: Beträge im Jahr. `workExpenses` sind alle Werbungskosten zusammen, sie zählen erst über dem Pauschbetrag. `specialExpenses` sind Sonderausgaben ohne Vorsorge und Krankenkasse, nur der absetzbare Teil, bei Kinderbetreuung 80 %. `taxCredit` mindert die Steuer selbst, bei Handwerkern 20 % der Arbeitskosten.
- **Annahmen:** Übernimm die Einträge in `assumptions` aus dem Beispiel, solange der Mensch nichts anderes will. Sag ihm, dass sie von der App stammen. Ändert er einen Wert, setz `asOf` auf heute und `source` auf die Herkunft.
- **Schwankungen** (`volatility-…`) gelten nur für die Simulation und dürfen fehlen, dann nimmt die App ihre Vorgaben. In `source` steht „Gemessen: …“ mit der Datenquelle oder „Eigene Annahme“, danach kennzeichnet die App den Wert. Schreib „Gemessen“ nur, wenn du die Quelle kennst.
- **Szenarien** sind Varianten, die die App vergleicht. Ein guter Anfang sind niedrige und hohe Aktienrendite, hohe Inflation, früher in Rente und, wenn unverheiratet, Heirat, wie im Beispiel. `target` nennt den Pfad, Listeneinträge über ihre `id`: `persons.kim.retirementAge`. `scope` ist `household` oder die `id` einer Person.
- **`snapshots`** bleibt am Anfang leer. Später kommen dort tatsächliche Stände von Konten und Depots dazu, alte ändern sich nie. Die App vergleicht sie mit dem Plan, sobald ein Datum nach `household.asOf` alle Konten und Depots mit `coversRetirement` enthält. `asOf` und die Werte der Positionen bleiben dafür, wie sie sind. Will der Mensch sie doch auf den neuesten Stand bringen, soll er die alte Datei aufheben: Die App kann den neuen Plan mit ihr vergleichen. Lass die ids dabei gleich.

## Prüfliste

Die App lehnt eine Datei ab, die gegen die Feldbeschreibung oder eine dieser Regeln verstößt:

- Unbekannte Felder sind nicht erlaubt. `version` ist 1.
- Jede `id` besteht aus Kleinbuchstaben, Ziffern und Bindestrichen, beginnt mit einem Buchstaben und kommt in ihrer Liste nur einmal vor.
- Es gibt einen oder zwei Erwachsene. `firstYear` liegt nicht vor dem Jahr von `asOf`.
- Diese Annahmen sind alle da: {{assumptions}}. Schwankungen (`volatility-…`) liegen zwischen 0 und 1.
- Anteile in `owners`, `split` und `defaultSplit` ergeben zusammen genau 1, und keine Person steht doppelt darin.
- Jede genannte Person und Position gibt es. In `split` und `defaultSplit` stehen nur Erwachsene. Kinder besitzen nur Konten und Depots, und die gehören ihnen allein.
- Ein Rentenvertrag und eine gesetzliche Rente gehören genau einer Person.
- Rürup hat `payout: "annuity"` und `startAge` ab 62.
- Ein Kredit mit `fixedUntil` hat auch `followUpRate`. `securedBy` nennt eine vorhandene Position.
- `sale` gibt es nur für `property` und `business`, `incomeLoss` nur für Erwachsene.
- Ein `oneOff` mit `taxedAs: "employment"` ist eine Einnahme und hat genau eine Person in `split`.
- Ereignisse in Szenarien haben eine eigene `id`, die unter `events` nicht vorkommt. Jedes `target` gibt es.

## Beispiel

Ein vollständiger Plan mit erfundenen Werten:

```json
{{example}}
```

## Feldbeschreibung

Alle Felder, Beschreibungen auf Englisch. `?` heißt, dass das Feld fehlen darf. Nach `=` steht die Vorgabe, die dann gilt, nach `//` eine Erklärung, `|` trennt die Möglichkeiten. `id` und Monat wie oben beschrieben, ein Tag ist `"2026-12-31"`, eine Liste ein JSON-Array. Grenzen bei Zahlen gehören dazu:

```
{{fields}}
```

Ende der Anleitung.
