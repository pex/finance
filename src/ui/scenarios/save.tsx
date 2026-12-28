import { planSchema, type Plan, type Scenario } from "../../schema.ts";
import { downloadPlan } from "../download.ts";
import { slug } from "./variant.ts";

/** Asks for a name and saves the variant as a scenario in a new plan file. */
export function SaveButton(props: { plan: Plan; scenario: (id: string, name: string) => Scenario; onSaved: (plan: Plan) => void }) {
  let dialog!: HTMLDialogElement;
  let nameInput!: HTMLInputElement;
  const save = (e: SubmitEvent) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    dialog.close();
    const scenario = props.scenario(slug(name, props.plan.scenarios.map((s) => s.id)), name);
    const next = planSchema.parse({ ...props.plan, scenarios: [...props.plan.scenarios, scenario] });
    downloadPlan(next, scenario.id);
    props.onSaved(next);
  };
  return (
    <>
      <button class="button primary" onClick={() => dialog.showModal()}>Speichern</button>
      <dialog ref={dialog} aria-labelledby="save-title">
        <form onSubmit={save}>
          <h2 class="strong" id="save-title">Szenario speichern</h2>
          <label>Name
            <input ref={nameInput} type="text" required pattern=".*\S.*" title="Ein Name mit mindestens einem Zeichen" placeholder="z. B. Früher in Rente" maxlength={60} />
          </label>
          <p class="soft small">Lädt eine neue Plandatei mit diesem Szenario herunter. Die bisherige bleibt unverändert.</p>
          <div class="actions">
            <button type="button" class="button" onClick={() => dialog.close()}>Abbrechen</button>
            <button class="button primary">Speichern</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
