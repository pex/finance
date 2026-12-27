/** File next to the app, written by the build. It explains the plan file to an AI. */
export const GUIDE_FILE = "plan-anleitung.txt";

/** What the reader pastes into their AI to start. */
export const startPrompt = (guideUrl: string) => `Hilf mir, eine Plandatei für die Web-App „Finanzplan“ zu erstellen.

Lies zuerst die vollständige Anleitung: ${guideUrl}
Sie enthält den Ablauf, alle Regeln, ein Beispiel und die Feldbeschreibung. Halte dich genau daran.

Kannst du die Adresse nicht öffnen oder nur einen Teil lesen, dann rate das Format nicht. Bitte mich stattdessen, die Datei ${GUIDE_FILE} hochzuladen. Ich kann sie in der App herunterladen.

Führe mich danach Schritt für Schritt durch die Fragen. Erfinde nichts und markiere, was fehlt oder geschätzt ist. Frag nicht nach Kontonummern, Steuernummern oder ähnlichen Angaben. Am Ende gib mir die vollständige Datei finanzplan.json.`;

/** What the reader sends back if the app rejects the file. */
export const fixPrompt = (problem: string, guideUrl: string) => `Die App „Finanzplan“ lehnt die Plandatei ab:

${problem}

Korrigiere nur diese Fehler, ändere sonst nichts und gib mir wieder die vollständige Datei. Die Regeln stehen in der Anleitung: ${guideUrl}`;
