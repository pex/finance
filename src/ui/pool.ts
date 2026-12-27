/** Shares tasks out among a few workers. Urgent tasks go first, the order of the answers does not matter. */
export interface Pool<Task, Answer> {
  /** Cancelling drops the tasks that have not started, the promise then never settles. */
  run: (tasks: readonly Task[], urgent: boolean) => { result: Promise<Answer[]>; cancel: () => void };
}

interface Item<Task, Answer> {
  task: Task;
  done: (answer: Answer) => void;
  fail: (error: Error) => void;
}

export function createPool<Task, Answer>(create: () => Worker, size: number): Pool<Task, Answer> {
  type Entry = Item<Task, Answer>;
  let urgentItems: Entry[] = [];
  let laterItems: Entry[] = [];
  const idle: Worker[] = [];
  let count = 0;

  const next = () => {
    while (urgentItems.length + laterItems.length > 0 && (idle.length > 0 || count < size)) {
      const item = (urgentItems.shift() ?? laterItems.shift())!;
      const worker = idle.pop() ?? (count++, create());
      worker.onmessage = (e: MessageEvent<Answer>) => {
        idle.push(worker);
        item.done(e.data);
        next();
      };
      worker.onerror = (e) => {
        worker.terminate();
        count--;
        item.fail(new Error(e.message));
        next();
      };
      worker.postMessage(item.task);
    }
  };

  return {
    run(tasks, urgent) {
      let items: Entry[] = [];
      const cancel = () => {
        const dropped = new Set(items);
        urgentItems = urgentItems.filter((x) => !dropped.has(x));
        laterItems = laterItems.filter((x) => !dropped.has(x));
      };
      const result = new Promise<Answer[]>((resolve, reject) => {
        const answers: Answer[] = [];
        let missing = tasks.length;
        items = tasks.map((task, i) => ({
          task,
          done: (answer) => {
            answers[i] = answer;
            if (--missing === 0) resolve(answers);
          },
          fail: (error) => {
            cancel();
            reject(error);
          },
        }));
      });
      (urgent ? urgentItems : laterItems).push(...items);
      next();
      return { result, cancel };
    },
  };
}
