# Finance planner

Projects the finances, assets and pensions of a household with one or two adults and children, based on German tax
and social security rules. A static web app without a backend: the plan is a local JSON file and never leaves the device.
It calculates with fixed assumptions and simulates fluctuating returns. Withdrawals in retirement
follow the planned expenses or one of three rules.

**All example data is made up. This is not financial or tax advice.**

    npm install
    npm run dev       # web app, open the example plan from the start screen
    npm run build     # static files in dist/
    npm test
    node cli.ts check examples/plan.json
    node cli.ts diff examples/plan.json --scenario return-low
    node cli.ts diff old.json new.json

Requires Node 26 (22.18 or later works). The app itself is in German, including the validation messages it shares
with the command line. Real plans do not belong in this repo.

## Creating a plan with an AI
The start screen copies a prompt for any AI assistant with the whole guide in it, because many assistants only see a
summary of a linked page. The German guide has the interview, the rules, an example plan and all fields. It comes from
`src/guide/plan-guide.md`, `examples/plan.json` and `src/schema.ts`. The build also writes the text to
`plan-anleitung.txt` next to the app, for assistants that take a file more easily. If the app rejects a plan, it offers
the error as a prompt as well.

## Licenses of the packages
The build collects the licenses of all bundled packages and the font in `lizenzen.txt`, linked from the start screen.

## Deployment
Every push to `main` is checked and then deployed to GitHub Pages (`.github/workflows/pages.yml`).

- "GitHub Actions" must be selected as the source under Settings > Pages, otherwise only the checks run.
- All sites on the same `github.io` address share browser storage. If another site is added there, this one needs
  its own domain.
- `npm run check-repo` fails if the current state or the history contains a plan file besides `examples/plan.json`.
- The CSP is a `<meta>` tag at the top of `<head>` because Pages does not support custom headers.

## How it calculates
- One step per year and person, loans monthly. Pensions and contracts start in the exact month.
- Payments happen at mid-year. Withdrawals come from accounts first, then from depots.
- Each person saves only what is left after their own expenses, up to the contributions in the plan.
- In the household view, one person steps in when the other runs out of money (`household.mutualSupport`), and the
  survivor inherits. Neither happens in the view of a single person.

## Marking open points in a plan
Points on the timeline of the overview are stages of life, sales, and one-off payments of at least 1 % of the highest
amount in the curve (`VISIBLE_SHARE` in `src/ui/milestones.ts`). Smaller payments count as well, but only "Annahmen" lists them.

"Annahmen" groups the plan into six categories and counts what deserves a second look. It reads this from the `name` and
`note` of an entry: "fehlt" or "unbekannt" marks a missing value, "geschätzt", "Schätzung", "Annahme" or "angenommen" an
estimate. Assumptions with a source are marked once `asOf` is older than a year.

## Does the money last?
The app groups scenarios by the first value or event they change (`topicOf` in `src/ui/scenarios.ts`), so plans need no field
for it.

Every scenario gets a status, for the assumed returns without fluctuations:

- "Trägt": no shortfall until the end of the plan.
- "Wird knapp": no shortfall, but at some point in retirement the accounts and depots cover fewer than three further
  years of withdrawals (`TIGHT_YEARS` in `src/engine/index.ts`). Inheritance tax and one-off expenses do not count.
- "Reicht nicht": a shortfall before the end of the plan.

The app says "Erspartes" for the accounts and depots that cover retirement. After they are used up, it names the median
monthly shortfall of the following years, without inheritance tax and one-off expenses, and only if every one of them has
a shortfall. "Die Renten laufen weiter" needs a pension in all of these years. The view of one person names what it leaves
out: the partner's money, and house and company unless sold.

## Simulation
- 1,000 random paths of returns and inflation, shared out among web workers. The result is how often the money lasts, plus percentiles
  per year. `simulation.seed` and `simulation.runs` in the plan change the draws, the same seed gives the same result.
- The assumed return is the median path. Yearly fluctuations are log-normal, their size comes from the optional
  assumptions `volatility-*`. Defaults and correlations are in `src/engine/returns/random.ts`.
- Measured are the fluctuation of equity (19.5 %, MSCI World in DM and euros with net dividends, 1970 to 2024,
  [return triangle](https://de.scalable.capital/assets/kcbf79ije7q7/4ierknd9Loj89ILZoMdi8Z/c3271244b1a9c89fdd202beb91e429a2/202501_MSCI_World_DEU_Renditedreiecke_Slides.pdf)
  of Scalable Capital) and the size and persistence of inflation surprises (World Bank via FRED, series
  [FPCPITOTLZGDEU](https://fred.stlouisfed.org/data/FPCPITOTLZGDEU)). All other fluctuations, the correlations and the
  mean returns are assumed. The index data itself may not be passed on and is not in this repo.
- The app marks these inputs by the words "Gemessen" and "Annahme" in `source`.
- Inflation surprises carry over to the following years, as in German data since 1960.
- The curves show the spread: 25th to 75th percentile, on the overview also 10th to 90th. The scale fits the inner band,
  the outer one may be cut off at the top.
- A plan and its variants face the same random paths, so differences come from the plan and not from chance.
- No historical returns are included: the usual long-term data set forbids commercial use and requires the same license.

## Withdrawal rules
Set in `household.withdrawal`, for fixed returns and simulations alike:

- `need`: as much as the planned expenses require (default).
- `fixed`: a share of the assets at retirement, then the same purchasing power every year.
- `percentage`: the same share of the current assets every year.
- `dynamic`: like `percentage`, but the real change per year is limited (`maxIncrease`, `maxDecrease`).

With a rule, everyday expenses follow the money: income plus withdrawal minus taxes, insurance and loans. They never fall
below `minimumShare` of the plan while there is money left. "The money lasts" then means that this minimum is covered, so
compare rules by the leanest year as well.

## Simplifications
- Actual totals are compared with the plan spread evenly over the year, one-off payments included. The usual range
  comes from the simulation and is an estimate within a year.
- One-off income is tax-free unless `taxedAs` is `employment`. A bonus is then taxed at the normal schedule, without the
  Fünftelregelung (a relief for some multi-year payments).
- Withdrawal rules start with the first full year in which all adults are retired. Rates count after tax on sales.
  One-off payments, inheritance tax and taxes on one-off income come on top of the budget.
- Simulated stock returns are independent from year to year and extreme crashes are rather too rare. Life spans are fixed.
- Current tax law, thresholds move with `tax-indexation`. No church tax. Tax refunds count in the year they are for.
- Kindergeld or child tax allowance (Kinderfreibetrag), whichever is better, until `childBenefitUntilAge`. All adults
  count as parents and get half each, the survivor both halves. The comparison uses the statutory Kindergeld, the income
  itself stays an entry in `cashflows`.
- Work expenses, special expenses and tax credits only as entered in `taxRelief`. Legal limits are not checked, so enter
  the deductible part, for example 80 % of childcare costs.
- Capital income is always taxed at the flat rate (Abgeltungsteuer), without Günstigerprüfung (the option to use the
  personal rate if lower) and without offsetting losses. Average cost basis instead of first in, first out.
  Children's depots are tax-free.
- Funds are treated as accumulating. The Vorabpauschale (advance tax on fund returns) is paid in the same year.
- Company distributions are taxed at the flat rate, without the option of the Teileinkünfteverfahren (taxing 60 % at
  the personal rate).
- Statutory pension from 63 with deductions, without checking the qualifying period. It accrues evenly.
- The survivor inherits everything, children inherit nothing. No tax relief for business assets.
- Paying off a loan when selling the house costs no early repayment penalty.
- Private health insurance: the premium rises evenly, switching is not supported.
