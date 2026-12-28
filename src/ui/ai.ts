/** File next to the app, written by the build, with the same text that the button copies. */
export const GUIDE_FILE = "plan-anleitung.txt";

/** What the reader pastes into their AI to start. It holds the whole guide, because many AIs only get a summary of a linked page. */
export const startPrompt = (guide: string) => `Hilf mir, eine Plandatei für die Web-App „Finanzplan“ zu erstellen.

Unten steht die vollständige Anleitung mit Ablauf, Regeln, Beispiel und Feldbeschreibung. Lies sie ganz und halte dich genau daran. Sie endet mit „Ende der Anleitung.“ Fehlt diese Zeile, dann rate das Format nicht, sondern bitte mich, die Datei ${GUIDE_FILE} hochzuladen. Ich kann sie in der App herunterladen.

Führe mich danach Schritt für Schritt durch die Fragen. Erfinde nichts und markiere, was fehlt oder geschätzt ist. Frag nicht nach Kontonummern, Steuernummern oder ähnlichen Angaben. Am Ende gib mir die vollständige Datei finanzplan.json.

---

${guide}`;

/** What the reader sends back if the app rejects the file. */
export const fixPrompt = (problem: string) => `Die App „Finanzplan“ lehnt die Plandatei ab:

${problem}

Korrigiere nur diese Fehler, ändere sonst nichts und gib mir wieder die vollständige Datei. Halte dich an die Anleitung vom Anfang. Liegt sie dir nicht vor, bitte mich, die Datei ${GUIDE_FILE} hochzuladen. Ich kann sie in der App herunterladen.`;
