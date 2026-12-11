// Scope the public participant ID to one table. Neither pupil names, room
// secrets nor class codes need to be stored to reclaim a seat on reload.
function browserKey() {
  const key = "fortellerom.bordplass.v1";
  for (const storage of ["localStorage", "sessionStorage"]) {
    try {
      const store = globalThis[storage];
      const value = store.getItem(key);
      if (value) return value;
      const fresh = crypto.randomUUID();
      store.setItem(key, fresh);
      return fresh;
    } catch {
      // Storage can be disabled in a managed browser.
    }
  }
  return crypto.randomUUID();
}

async function digest(text) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Keep the lock while recording, even if the network or a background tab
// pauses its timers. The browser also releases it if the tab crashes.
function lockTab(name) {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise((release) => resolve(release));
      })
      .catch(reject);
  });
}

// Older browsers without Web Locks can still ask an open tab to keep its seat.
async function checkOtherTabs(name) {
  if (!globalThis.BroadcastChannel) return () => {};
  const channel = new BroadcastChannel(name);
  const token = crypto.randomUUID();
  let occupied = false,
    joined = false;
  channel.onmessage = ({ data }) => {
    if (data?.ask) {
      if (joined || token < data.ask) channel.postMessage({ busy: data.ask });
      else occupied = true;
    }
    if (data?.busy === token) occupied = true;
  };
  channel.postMessage({ ask: token });
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (occupied) {
    channel.close();
    return null;
  }
  joined = true;
  return () => channel.close();
}

export async function takeSeat(group, secret) {
  const scope = "fortellerom-bord-" + (await digest(secret || group));
  let release;
  try {
    release = await lockTab(scope);
  } catch {
    release = await checkOtherTabs(scope);
  }
  if (!release) return null;
  try {
    const hex = await digest(browserKey() + "/" + scope);
    const id = hex
      .slice(0, 32)
      .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
    return { id, release };
  } catch (error) {
    release();
    throw error;
  }
}
