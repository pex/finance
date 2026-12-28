import { createSignal, onSettled, Show } from "solid-js";
import { z } from "zod";
import exampleText from "../../../examples/plan.json?raw";
import { planGuide } from "../../guide/guide.ts";
import guideTemplate from "../../guide/plan-guide.md?raw";
import { planSchema, type Plan } from "../../schema.ts";
import { day } from "../format.ts";
import type { PlanFile } from "../main.tsx";
import { fixPrompt, GUIDE_FILE, startPrompt } from "../ai.ts";
import { LICENSES_FILE } from "../labels.ts";
import { CopyButton } from "../parts.tsx";
import { forget, recall, remember } from "../storage.ts";

function parse(text: string): { plan: Plan } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { error: `Die Datei ist kein gültiges JSON: ${(error as Error).message}` };
  }
  const result = planSchema.safeParse(raw);
  return result.success ? { plan: result.data } : { error: z.prettifyError(result.error) };
}

export function Start(props: { loaded: PlanFile | null; open: (file: PlanFile) => void }) {
  const [remembered, setRemembered] = createSignal<PlanFile | null>(null);
  const [keep, setKeep] = createSignal(false);
  const [problem, setProblem] = createSignal<{ title: string; detail?: string } | null>(null);
  const shown = () => props.loaded ?? remembered();

  onSettled(() => {
    recall()
      .then((saved) => {
        if (!saved) return;
        setKeep(true);
        const result = parse(saved.text);
        if ("error" in result) setProblem({ title: "Der gemerkte Plan passt nicht mehr zu dieser Version. Bitte öffne die Datei neu." });
        else setRemembered({ plan: result.plan, name: saved.name });
      })
      .catch(() => {});
  });

  const store = async (on: boolean, file: PlanFile | null) => {
    setKeep(on);
    try {
      if (!on) await forget();
      else if (file) await remember({ name: file.name, text: JSON.stringify(file.plan) });
    } catch {
      setKeep(false);
      setProblem({ title: on ? "Der Browser konnte den Plan nicht merken." : "Der gemerkte Plan ließ sich nicht löschen." });
    }
  };

  const pick = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    if (!chosen) return;
    const result = parse(await chosen.text());
    if ("error" in result) return setProblem({ title: `${chosen.name} lässt sich nicht öffnen.`, detail: result.error });
    const file = { plan: result.plan, name: chosen.name };
    if (keep()) await store(true, file);
    props.open(file);
  };

  const openExample = () => {
    const result = parse(exampleText);
    if ("plan" in result) props.open({ plan: result.plan, name: "Beispielplan" });
  };

  return (
    <div class="start">
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d="M0 92C25 82 42 50 60 26C74 12 88 16 100 24L100 100L0 100Z" fill="#BDD9F3" />
        <path d="M0 96C28 90 44 66 60 50C74 40 88 50 100 62L100 100L0 100Z" fill="#A3C9EC" />
        <path d="M0 94C27 86 43 58 60 38C74 26 88 34 100 44" fill="none" stroke="#1558B0" stroke-width="3" vector-effect="non-scaling-stroke" />
      </svg>
      <main>
        <div><h1>Finanzplan</h1><p>Der Finanzplan bleibt auf diesem Gerät.</p></div>
        <div class="start-card">
          <Show when={shown()}>
            {(file) => (
              <>
                <div class="file-line"><strong>{file().name}</strong><span class="muted small">Stand {day(file().plan.household.asOf)}</span></div>
                <button class="button primary" onClick={() => props.open(file())}>Plan öffnen</button>
              </>
            )}
          </Show>
          <label class={["button", { primary: !shown() }]}>
            {shown() ? "Andere Datei wählen" : "Plandatei wählen"}
            <input type="file" accept=".json,application/json" class="file" onChange={(e) => void pick(e.currentTarget)} />
          </label>
          <label class="keep">
            <input type="checkbox" checked={keep()} onChange={(e) => void store(e.currentTarget.checked, shown())} />
            <span>Auf diesem Gerät merken<br /><span class="muted small">{keep()
              ? "Der Plan bleibt in diesem Browser gespeichert, auch wenn du ihn beendest. Haken entfernen löscht ihn. Änderungen an der Datei kommen erst an, wenn du sie neu öffnest."
              : "Ohne Haken ist der Plan weg, sobald du die Seite neu lädst oder schließt."}</span></span>
          </label>
        </div>
        <div role="alert">
          <Show when={problem()} keyed>{(p) => <div class="problem"><strong>{p.title}</strong>{p.detail && <><pre>{p.detail}</pre><CopyButton done="Fehlermeldung kopiert" next="Füge sie jetzt in den Chat mit deiner KI ein." text={() => fixPrompt(`${p.title}\n${p.detail}`)}>Fehler für die KI kopieren</CopyButton></>}</div>}</Show>
        </div>
        <details class="start-card with-ai">
          <summary>Plan mit KI erstellen</summary>
          <ol>
            <li>Kopiere den Auftrag mit der ganzen Anleitung und füge ihn in Claude oder eine andere KI ein.</li>
            <li>Beantworte die Fragen. Was du nicht weißt, bleibt offen.</li>
            <li>Speichere die fertige Datei und öffne sie hier.</li>
          </ol>
          <CopyButton primary done="Auftrag kopiert" next="Öffne jetzt Claude oder eine andere KI und füge den Auftrag dort ein." text={() => startPrompt(planGuide(guideTemplate, exampleText))}>Auftrag kopieren</CopyButton>
          <p class="small">Nimmt deine KI einen so langen Text nicht an? Dann lade ihr den <a href={GUIDE_FILE} download={GUIDE_FILE}>Auftrag als Datei</a> hoch.</p>
          <p class="muted small">Diese App sendet nichts ins Netz. Was du einer KI schreibst, verarbeitet aber deren Anbieter. Lass Kontonummern und Steuernummern weg.</p>
        </details>
        <button class="button example" onClick={openExample}>Beispielplan ansehen</button>
        <a class="licenses" href={LICENSES_FILE}>Lizenzen</a>
      </main>
    </div>
  );
}
