export const credential = "fortellerom-kafe-laerernokkel-v1";
const tabOnly = credential + "-kun-fanen";

function get(storage, store, item) {
  try {
    return storage[store].getItem(item);
  } catch {
    return null;
  }
}

export function savedLogin(storage = window) {
  const temporary = get(storage, "sessionStorage", tabOnly);
  if (temporary) return { key: temporary, remember: false };
  const saved = get(storage, "localStorage", credential);
  if (saved) return { key: saved, remember: true };
  // Existing tabs used the same name for session and persistent credentials.
  const legacy = get(storage, "sessionStorage", credential);
  if (legacy) return { key: legacy, remember: true, legacy: true };
}

export function forgetLogin(storage = window) {
  for (const store of ["sessionStorage", "localStorage"]) {
    try {
      storage[store].removeItem(credential);
      if (store === "sessionStorage") storage[store].removeItem(tabOnly);
    } catch {}
  }
}

// Called only after the server has accepted this credential.
export function saveLogin(key, remember, storage = window) {
  if (remember) {
    try {
      storage.localStorage.setItem(credential, key);
      try {
        storage.sessionStorage.removeItem(credential);
        storage.sessionStorage.removeItem(tabOnly);
      } catch {}
      return "browser";
    } catch {}
  }
  forgetLogin(storage);
  try {
    storage.sessionStorage.setItem(tabOnly, key);
    return "tab";
  } catch {
    return "page";
  }
}
