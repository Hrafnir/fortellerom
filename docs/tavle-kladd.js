// Only the current draft lives in this browser. A second tab must not
// silently replace work saved by the first one.
export async function openDraft() {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("fortellerom-tavle", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("draft");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.onversionchange = () => db.close();
  const { project, revision } = await new Promise((resolve, reject) => {
    const store = db.transaction("draft").objectStore("draft");
    const data = store.get("project"),
      version = store.get("revision");
    store.transaction.oncomplete = () => resolve({ project: data.result, revision: version.result });
    store.transaction.onabort = () => reject(store.transaction.error);
  });
  let last = revision;
  return {
    project,
    save(next) {
      return new Promise((resolve, reject) => {
        const store = db.transaction("draft", "readwrite").objectStore("draft");
        const check = store.get("revision");
        const id = crypto.randomUUID();
        check.onsuccess = () => {
          if (check.result !== last) {
            reject(Error("Endret i en annen fane. Bruk Lagre fil."));
            store.transaction.abort();
            return;
          }
          store.put(next, "project");
          store.put(id, "revision");
        };
        store.transaction.oncomplete = () => {
          last = id;
          resolve();
        };
        store.transaction.onabort = () => reject(store.transaction.error);
      });
    },
  };
}
