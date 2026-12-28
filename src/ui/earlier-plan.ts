import { formatPlan, type Person, type Plan } from "../schema.ts";
import { day } from "./format.ts";
import * as M from "./model.ts";
import { byDate, countedStocks, ownedShare, yearEnds, type Checkpoint, type Gap } from "./progress.ts";

/** What an earlier plan expected, next to what the opened plan knows about the time since then. */
export interface Comparison {
  /** The same view in the earlier plan, whose ids may differ. */
  who: string;
  /** Oldest first. */
  points: Checkpoint[];
  /** The latest entry that does not count because amounts are missing. */
  incomplete: Gap | null;
}

/** Ids can change when a plan is written anew, names and months of birth hardly do. */
function samePerson(earlier: Plan, person: Person): Person | undefined {
  const candidates = earlier.persons.filter((p) => p.role === person.role);
  return candidates.find((p) => p.id === person.id && (p.name === person.name || p.birthMonth === person.birthMonth)) ?? candidates.find((p) => p.name === person.name);
}

/** Why a file cannot serve as the earlier plan at all, null if it can. */
export function unsuitable(earlier: Plan, plan: Plan): string | null {
  const [before, now] = [earlier.household.asOf, plan.household.asOf];
  if (before > now) return `Diese Datei hat den Stand ${day(before)} und ist damit neuer als der geöffnete Plan vom ${day(now)}. Öffne die neuere Datei und wähle hier die ältere.`;
  if (formatPlan(earlier) === formatPlan(plan)) return "Das ist der Plan, den du gerade geöffnet hast. Wähle eine ältere Datei.";
  if (!M.adultsOf(plan).some((p) => samePerson(earlier, p))) return "In dieser Datei stehen andere Personen als im geöffneten Plan.";
  return null;
}

/** Compares totals only, so accounts may have been opened, closed or renamed in between. A text says why nothing can be compared. */
export function compareWithEarlier(earlier: Plan, plan: Plan, who: string): Comparison | string {
  let earlierWho = "all";
  if (who === "all") {
    const adults = M.adultsOf(plan);
    const matched = new Set(adults.map((p) => samePerson(earlier, p)?.id));
    if (matched.has(undefined) || matched.size !== M.adultsOf(earlier).length) return "Im früheren Plan gehören andere Erwachsene zum Haushalt. Vergleichen lassen sich nur die einzelnen Personen.";
  } else {
    const person = samePerson(earlier, plan.persons.find((p) => p.id === who)!);
    if (!person) return `${M.personName(plan, who)} kommt im früheren Plan nicht vor.`;
    earlierWho = person.id;
  }

  const now = plan.household.asOf;
  const values = new Map(plan.positions.flatMap((p) => (p.kind === "depot" || p.kind === "account" ? [[p.id, p.value] as const] : [])));
  // The earlier plan decides what counts, otherwise its curve would be compared with something else.
  const before = countedStocks(earlier, earlierWho).map((p) => ({ id: p.id, name: p.name, share: ownedShare(p, earlierWho) }));
  const added = countedStocks(plan, who).filter((p) => !earlier.positions.some((e) => e.id === p.id)).map((p) => ({ id: p.id, name: p.name, share: ownedShare(p, who) }));
  const counted = [...before, ...added];
  const open = counted.filter((p) => values.has(p.id));

  // Both files can hold entries. Those in the opened plan count last, so they win.
  const entries = byDate([...earlier.snapshots, ...plan.snapshots], earlier.household.asOf).filter((e) => e.date !== now);
  if (now > earlier.household.asOf) entries.push({ date: now, values });
  entries.sort((a, b) => a.date.localeCompare(b.date));

  const between = yearEnds(earlier, earlierWho);
  const points: Checkpoint[] = [];
  let incomplete: Gap | null = null;
  for (const entry of entries) {
    // Until the date of the opened plan the earlier accounts existed, since then those of the opened plan.
    const missing = (entry.date < now ? before : open).filter((p) => !entry.values.has(p.id));
    if (missing.length > 0) {
      if (counted.some((p) => entry.values.has(p.id))) incomplete = { date: entry.date, missing: missing.map((p) => p.name) };
      continue;
    }
    const at = counted.length > 0 && between(entry.date);
    if (at) points.push({ date: entry.date, actual: counted.reduce((s, p) => s + (entry.values.get(p.id) ?? 0) * p.share, 0), planned: at.start + (at.end - at.start) * at.elapsed });
  }
  if (points.length > 0 || incomplete) return { who: earlierWho, points, incomplete };
  if (counted.length === 0) return "In beiden Plänen gibt es dafür keine Konten und Depots.";
  return now === earlier.household.asOf
    ? `Beide Pläne beginnen am ${day(now)}, und danach ist noch kein Stand eingetragen.`
    : `Für den ${day(now)} hat der frühere Plan noch nichts oder nichts mehr gerechnet.`;
}
