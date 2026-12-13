import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { htmlProject, extractHtmlProject, decodeBlock } from "../docs/kafe-htmlfil.js";

const slot = "<!--KAFE_DATA-->";
const page = "<!doctype html><title>Åpne Kafédialog 🎬</title><body>" + slot + "</body></html>";
const step = 768 * 1024;
const asFile = blob => new File([blob], "Økt 4.kafeprosjekt.html", { type: "text/html" });

test("multiple blocks survive export and direct import, including multibyte text and padding", async () => {
  const data = new Uint8Array(step * 2 + 7);
  for (let i = 0; i < data.length; i++) data[i] = i % 256;
  const progress = [];
  const html = await htmlProject(new Blob([data]), page, fraction => progress.push(fraction));
  assert.equal(html.type, "text/html;charset=utf-8");
  assert.deepEqual(progress, [0, step / data.length, 2 * step / data.length, 1]);
  const file = await extractHtmlProject(asFile(html));
  assert.equal(file.name, "Økt 4.kafeprosjekt");
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), data);
});

test("blocks decode one at a time, remove themselves and call completion with the byte count", async () => {
  const file = new Blob([new Uint8Array(step), '</script><script>alert("hei")</script>']);
  const html = await (await htmlProject(file, page)).text();
  assert.equal(html.includes("alert("), false);
  const actions = [];
  const element = { remove() { actions.push("remove"); } };
  const window = {
    kafeBlock(el, text) {
      assert.equal(el, element);
      actions.push(decodeBlock(text).length);
    },
    kafeComplete(size) { actions.push(size); },
  };
  for (const match of html.matchAll(/<script>(.*?)<\/script>/gs))
    runInNewContext(match[1], { window, document: { currentScript: element } });
  assert.deepEqual(actions, [step, "remove", file.size - step, "remove", file.size]);
});

test("the embedded decoder also works without native base64 methods", () => {
  const decode = runInNewContext("Uint8Array.fromBase64 = undefined; (" + decodeBlock.toString() + ")", { atob });
  assert.deepEqual([...decode("AP8=")], [0, 255]);
  for (const text of ["", "ab c", "abc", "abcd<>==", "====", "AAA=AAAA", "a".repeat(1048580)])
    assert.throws(() => decode(text));
});

test("invalid templates and malformed or incomplete HTML are rejected without executing any markup", async () => {
  const file = new Blob(["abc"]);
  await assert.rejects(htmlProject(file, page.replace(slot, "")));
  await assert.rejects(htmlProject(file, page + slot));
  await assert.rejects(htmlProject(new Blob(), page));
  const html = await (await htmlProject(file, page)).text();
  for (const value of [
    "<html><body>abc</body></html>",
    html.slice(0, -1),
    html.replace("KAFE_PROJECT_1", "KAFE_PROJECT_2"),
    html.replace("YWJj", "YW=J"),
    html.replace("YWJj", "YQ=="),
    html.replace("kafeBlock", "malicious"),
    html.replace("kafeComplete(3)", "kafeComplete(4)"),
    html.replace(/<script>.*?<\/script>/, ""),
  ]) await assert.rejects(extractHtmlProject(asFile(value)));
  const hostile = html.replace("<body>", "<body><script>throw Error('never execute')</script>");
  assert.equal(await (await extractHtmlProject(asFile(hostile))).text(), "abc");
});
