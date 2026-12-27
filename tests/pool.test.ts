import { expect, it } from "vitest";
import { createPool } from "../src/ui/pool.ts";

/** Answers with ten times the task as soon as the test says so. */
class FakeWorker {
  static list: FakeWorker[] = [];
  onmessage!: (e: { data: number }) => void;
  onerror!: (e: { message: string }) => void;
  task: number | null = null;
  constructor() { FakeWorker.list.push(this); }
  postMessage(task: number) { this.task = task; }
  terminate() { this.task = null; }
  answer() { const { task } = this; this.task = null; this.onmessage({ data: task! * 10 }); }
}
const setup = (size: number) => {
  FakeWorker.list = [];
  return createPool<number, number>(() => new FakeWorker() as unknown as Worker, size);
};
const busy = () => FakeWorker.list.map((w) => w.task);

it("keeps the order of the answers and puts urgent tasks first", async () => {
  const pool = setup(2);
  const later = pool.run([1, 2, 3], false);
  const urgent = pool.run([4], true);
  expect(busy()).toEqual([1, 2]);
  FakeWorker.list[1]!.answer();
  expect(busy()).toEqual([1, 4]);
  FakeWorker.list[1]!.answer();
  FakeWorker.list[1]!.answer();
  FakeWorker.list[0]!.answer();
  expect(await urgent.result).toEqual([40]);
  expect(await later.result).toEqual([10, 20, 30]);
});

it("drops cancelled tasks and goes on after a failure", async () => {
  const pool = setup(1);
  const cancelled = pool.run([1, 2, 3], true);
  const failing = pool.run([4, 5], true);
  const next = pool.run([6], false);
  cancelled.cancel();
  FakeWorker.list[0]!.answer();
  expect(busy()).toEqual([4]);
  FakeWorker.list[0]!.onerror({ message: "broken" });
  await expect(failing.result).rejects.toThrow("broken");
  expect(busy()).toEqual([null, 6]);
  FakeWorker.list[1]!.answer();
  expect(await next.result).toEqual([60]);
});
