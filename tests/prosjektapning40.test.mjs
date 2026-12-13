import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { acceptProjects, projectContents, projectAddress } from "../docs/kafe-prosjekt.js";

test("the installed app handles only teacher projects inside the GitHub Pages path", async () => {
  const home = new URL("https://example.org/fortellerom/kafe.html");
  const manifest = JSON.parse(await readFile(new URL("../docs/kafedialog.webmanifest", import.meta.url), "utf8"));
  const [handler] = manifest.file_handlers;
  const action = new URL(handler.action, home);
  assert.equal(action.pathname, home.pathname);
  assert.equal(new URL(manifest.start_url, home).href, home.href);
  assert.ok(action.href.startsWith(new URL(manifest.scope, home).href));
  assert.deepEqual(Object.values(handler.accept).flat(), [".kafeprosjekt"]);
  assert.equal(handler.launch_type, "multiple-clients");
  assert.equal(manifest.launch_handler.client_mode, "navigate-new");
  for (const icon of manifest.icons) {
    const png = await readFile(new URL("../docs/" + icon.src, import.meta.url));
    assert.equal(png.readUint32BE(16) + "x" + png.readUint32BE(20), icon.sizes);
  }
});

test("launching calls the normal file reader and refuses directories or inaccessible files", async () => {
  let consume;
  const calls = [], errors = [];
  acceptProjects(undefined, () => assert.fail(), () => assert.fail());
  acceptProjects({setConsumer: fn => { consume = fn; }}, files => calls.push(files), e => errors.push(e));
  const file = new File(["demo"], "Bord 3.KAFEPROSJEKT");
  const handle = {kind: "file", name: file.name, getFile: async () => file};
  await consume({});
  await consume({files: []});
  await consume({files: [handle]});
  assert.equal(calls[0][0], file);
  await consume({files: [{...handle, kind:"directory"}]});
  await consume({files: [{...handle, name:"test.kafe"}]});
  await consume({files: [{...handle, getFile: async () => { throw Error("access denied"); }}]});
  assert.equal(calls.length, 1);
  assert.equal(errors.length, 3);
  assert.match(errors[2], /Åpne lærerprosjekt/);
});

test("the hand-off link contains no project ID, credentials or task code", () => {
  assert.equal(projectAddress("https://example.org/fortellerom/kafe.html?rom=1#prosjekt/private"),
    "https://example.org/fortellerom/kafe.html#samle");
});

test("summaries explicitly flag a missing recording or incomplete table without blocking export", () => {
  const s = { expectedCount:3, images:[{blob:new Blob(["x"])}],
    people:[{name:"A",blob:new Blob(["a"])},{name:"B",blob:new Blob(["b"])}] };
  assert.match(projectContents(s).warning, /2 av 3/);
  s.people.push({name:"C"});
  assert.match(projectContents(s).warning, /Uten opptak fra C/);
  s.people[2].blob = new Blob(["c"]);
  assert.deepEqual(projectContents(s), {names:"A · B · C", count:3, bytes:4, warning:""});
  s.people[2].interrupted = true;
  assert.match(projectContents(s).warning, /Avbrutte opptak fra C/);
});
