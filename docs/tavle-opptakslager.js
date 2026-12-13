// One local recovery slot. Keep edits separate from the larger recording
// so a trim or a microphone adjustment never copies the whole media track.
export async function lessonCache() {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("fortellerom-tavlestudio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("recording");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.onversionchange = () => db.close();
  let revision;
  function transaction(action, write = false) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("recording", write ? "readwrite" : "readonly");
      const store = tx.objectStore("recording");
      const check = store.get("revision");
      const next = crypto.randomUUID();
      let read;
      tx.oncomplete = () => {
        revision = write ? next : check.result;
        resolve(read?.());
      };
      tx.onabort = () => reject(tx.error ?? Error("Opptaket er endret i en annen fane."));
      check.onsuccess = () => {
        if (write && check.result !== revision) return tx.abort();
        try {
          read = action(store);
          if (write) store.put(next, "revision");
        } catch (e) {
          tx.abort();
          reject(e);
        }
      };
    });
  }
  const lesson = await transaction(store => {
    const file = store.get("lesson"), latest = store.get("edit");
    return () => {
      const record = file.result;
      if (record && latest.result) {
        record.edit = latest.result.edit;
        record.people[0].gainDb = latest.result.gain;
      }
      return record;
    };
  });
  return {
    lesson,
    replace: s => transaction(store => {
      store.clear();
      if (s) store.put(s, "lesson");
    }, true),
    save: s => transaction(store => {
      store.put({edit:s.edit, gain:s.people[0].gainDb}, "edit");
    }, true),
  };
}
