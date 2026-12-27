/** Optionally remembered plan. There is at most one. */
export interface Remembered {
  name: string;
  text: string;
}

const run = <T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open("finance", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("plan");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("plan", mode);
      const request = action(tx.objectStore("plan"));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });

export const recall = (): Promise<Remembered | undefined> => run("readonly", (s) => s.get("current"));
export const remember = (plan: Remembered) => run("readwrite", (s) => s.put(plan, "current"));
export const forget = () => run("readwrite", (s) => s.delete("current"));

/** A remembered plan follows changes made in the app. Without one, or if the browser refuses, nothing happens. */
export const refreshRemembered = (plan: Remembered): Promise<unknown> => recall().then((old) => old && remember(plan)).catch(() => {});
