import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(new URL("../scripts/check-repo.ts", import.meta.url));
const plan = '{"persons": [], "positions": []}';
let dir: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" });
const commit = (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  git("add", "-A");
  git("commit", "-qm", "x");
};
const run = () => spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "repo-"));
  git("init", "-q");
  mkdirSync(join(dir, "examples"));
  commit({ "examples/plan.json": plan, "package.json": '{"name": "x"}' });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("allows only the example plan", () => {
  expect(run().status).toBe(0);
  commit({ "notes.txt": plan });
  expect(run()).toMatchObject({ status: 1, stderr: expect.stringContaining("notes.txt: plan file") });
});

it("finds deleted plans and copies of the example", () => {
  commit({ "copy.json": plan });
  git("rm", "-q", "copy.json");
  git("commit", "-qm", "remove");
  expect(run().stderr).toContain("copy.json");
});

it("rejects bank statements and documents", () => {
  commit({ "transactions.CSV": "a;b" });
  expect(run().stderr).toContain("transactions.CSV");
});
