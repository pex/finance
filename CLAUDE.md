# Finance planner

Static web app without a backend. The plan is a JSON file described by `src/schema.ts`.

## Real data
- Real plans, names, amounts and documents never belong in this repo, including tests, commits and pull requests.
- `examples/plan.json` is made up. `npm run check-repo` finds other plan files, also in the history, but cannot detect real values in the example.

## Language
- English for everything developers read: docs, code, comments, tests, CI, commits, pull requests, branch names.
- German for everything the app shows: UI text, validation messages in `src/schema.ts` and `src/scenario.ts`, names and sources in the example plan.
- Keep German legal terms without a clean translation, such as Teilfreistellung, and explain them briefly in English.

## Maintaining a plan
- Run `node cli.ts check <plan.json>` after every change, `--write` fixes the formatting.
- Before larger changes, make a copy and show `node cli.ts diff <old> <new>` afterwards.
- Only add to `snapshots`, never change them.
- Every assumption needs `asOf` and `source`. Update both when changing it.
- Amounts in today's euros. Whole euros, with cents for contracts and official notices.

## Development
- Commit messages: English, short and clear, without a Claude note.
- Pull requests: no first names and no links to Claude.
- Descriptive branch names such as `add-monte-carlo`, without tool names or ids.
- `npm test`, `npm run typecheck`. Run `npm run schema` after schema changes.
- `src/guide/plan-guide.md` tells other AIs how to write a plan. Add new fields that need explaining, and every new rule from `superRefine` in `src/schema.ts`.
- `src/engine/` imports no packages and does not modify the plan.
- Calculate in nominal euros. Only `src/engine/index.ts` converts to today's euros.
- Random numbers only through `normals()` in `src/engine/returns/random.ts`, never `Math.random`.
- Statutory values and their sources are in `src/engine/tax/values.ts`. Review and extend them every year.
- UI in `src/ui/` with Solid 2. Insert text only through JSX, never as HTML. Load nothing at runtime, the CSP in the build forbids it.
- Solid 1 and React patterns do not apply, see `node_modules/solid-js/CHEATSHEET.md`. Views and most components may destructure props, because a new plan or person opens a new view. Read props that change as `props.x`.
- Wording and amounts belong in plain modules such as `wording.ts` and `cards.ts`, so that they can be tested without a browser.
- Add new simplifications to the README and `src/ui/labels.ts`.
