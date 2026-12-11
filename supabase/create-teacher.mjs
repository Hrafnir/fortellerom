// Local operator utility. Register only the printed digest in the SQL editor.
import { mkdir, writeFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const name = process.argv[2];
if (!/^[a-zA-Z0-9_-]{1,40}$/.test(name || "")) {
  throw Error("Velg en kort identifikator med bokstaver, tall eller bindestrek.");
}
const dir = new URL("../privat/", import.meta.url);
await mkdir(dir, { recursive: true, mode: 0o700 });
const file = new URL("Kafedialog-" + name + ".txt", dir);
const key = randomBytes(32).toString("hex");
await writeFile(file, key + "\n", { flag: "wx", mode: 0o600 });
const hash = createHash("sha256").update(key).digest("hex");
console.log("Privat nøkkelfil", fileURLToPath(file));
console.log("insert into kafe_private.teachers (key_hash) values ('" + hash + "');");
