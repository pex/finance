import { execFileSync } from "node:child_process";

/**
 * Fails if the repo contains any plan file besides the example, in the current state
 * or anywhere in the history. Plans are detected by content, not by name.
 * The script cannot know whether the example itself contains real values.
 */
const EXAMPLE = "examples/plan.json";
const PLAN_KEYS = ["household", "persons", "assumptions", "positions", "cashflows", "snapshots"];
const PRIVATE_FILES = /\.(csv|pdf|xlsx?|ods|numbers|docx?)$/i;

const git = (args: string[], input?: string) => execFileSync("git", args, { input, maxBuffer: 1 << 30 });

function isPlan(text: string): boolean {
  if (!/^\s*\{/.test(text)) return false;
  try {
    const value = JSON.parse(text.trim()) as object;
    return PLAN_KEYS.filter((key) => Object.hasOwn(value, key)).length >= 2;
  } catch {
    return false;
  }
}

if (git(["rev-parse", "--is-shallow-repository"]).toString().trim() === "true") {
  console.error("The history is incomplete. Check out with fetch-depth: 0.");
  process.exit(1);
}

// All files from all commits, plus the staged state.
const blobs = new Map<string, Set<string>>();
const add = (hash: string, path: string) => blobs.set(hash, (blobs.get(hash) ?? new Set()).add(path));
const commits = git(["rev-list", "--all", "HEAD"]).toString().split("\n").filter(Boolean);
const entries = [
  ...commits.map((c) => git(["ls-tree", "-rz", c]).toString()),
  git(["ls-files", "-sz"]).toString(),
].flatMap((list) => list.split("\0").filter(Boolean));
for (const entry of entries) {
  const tab = entry.indexOf("\t");
  const hash = entry.slice(0, tab).split(" ").find((x) => /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(x));
  if (hash && !entry.startsWith("160000")) add(hash, entry.slice(tab + 1));
}

const problems = new Set<string>();
for (const [hash, paths] of blobs) {
  const others = [...paths].filter((p) => p !== EXAMPLE);
  if (others.length === 0) continue;
  for (const p of others) if (PRIVATE_FILES.test(p)) problems.add(`${p}: documents do not belong in the repo`);
  if (isPlan(git(["cat-file", "blob", hash]).toString("utf8").replace(/^\uFEFF/, ""))) for (const p of others) problems.add(`${p}: plan file`);
}

if (problems.size > 0) {
  console.error(`Not allowed, in the current state or the history:\n${[...problems].map((p) => `- ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`No plan file besides ${EXAMPLE}, checked ${commits.length} commits`);
