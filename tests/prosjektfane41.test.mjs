import test from "node:test";
import assert from "node:assert/strict";
import { openInTab, receiveProject } from "../docs/kafe-fane.js";
import { browserProject } from "../docs/kafe-apningsside.js";
import { extractHtmlProject } from "../docs/kafe-htmlfil.js";
import { encodeProject, decodeSession, newSession } from "../docs/kafe-store.js";
import { newAssessment } from "../docs/kafe-vurdering.js";
import { initialShot } from "../docs/kafe-cut.js";
import { initialLayout } from "../docs/kafe-layout.js";

const origin = "https://hrafnir.github.io";
const url = origin + "/fortellerom/kafe.html?v=kd41";
const id = crypto.randomUUID();
const project = new File(["ABC"], "Elever.kafeprosjekt");

function windows() {
  const sent = [], messages = new Set(), timers = new Set();
  const other = {postMessage(data, to) { sent.push({data, to}); }};
  const win = {
    location: {origin, hash: "#fil/" + id},
    opener: other, history: {replaceState(_, __, hash) { win.location.hash = hash; }},
    crypto: {randomUUID: () => id},
    open(href, target) { assert.equal(href, url + "#fil/" + id); assert.equal(target, "_blank"); return other; },
    addEventListener(_, fn) { messages.add(fn); },
    removeEventListener(_, fn) { messages.delete(fn); },
    setInterval(fn) { win.tick = fn; return fn; },
    clearInterval() { win.tick = null; },
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  win.top = win;
  async function receive(type, options = {}) {
    for (const fn of messages) await fn({origin, source:other, data:{id, type}, ...options});
  }
  return {win, other, sent, receive, messages, timers};
}

test("the launcher only releases a project once to the expected origin, window and launch ID", async () => {
  const {win, sent, receive, messages, timers} = windows();
  const done = openInTab(project, url, win);
  await receive("kafe-ready", {origin:"https://example.org"});
  await receive("kafe-ready", {source:{}});
  await receive("kafe-ready", {data:{type:"kafe-ready", id:"wrong"}});
  await receive("kafe-done");
  assert.deepEqual(sent, []);
  await receive("kafe-ready");
  await receive("kafe-ready");
  assert.deepEqual(sent, [{data:{type:"kafe-project", id, file:project}, to:origin}]);
  await receive("kafe-done", {data:{type:"kafe-done", id, ok:true}});
  await done;
  assert.equal(messages.size + timers.size, 0);
});

test("a blocked tab or missing reply permits a retry and never sends the project", async () => {
  const {win, sent, messages, timers} = windows();
  const timeout = openInTab(project, url, win);
  Array.from(timers)[0]();
  await assert.rejects(timeout, /Ingen kontakt/);
  const closed = openInTab(project, url, win);
  win.opener.closed = true;
  win.tick();
  await assert.rejects(closed, /lukket/);
  assert.equal(win.tick, null);
  win.open = () => null;
  await assert.rejects(openInTab(project, url, win), /Tillat/);
  assert.equal(messages.size + timers.size + sent.length, 0);
});

test("only a file from the opener enters the normal reader, and the reply contains no project data", async () => {
  const {win, receive, sent, messages} = windows();
  const opened = [];
  receiveProject(async file => {opened.push(await file.text());return true;}, () => {}, win);
  assert.equal(win.location.hash, "#samle");
  assert.deepEqual(sent[0].data, {type:"kafe-ready", id});
  const data = {type:"kafe-project", id, file:project};
  await receive("", {source:{}, data});
  await receive("", {origin:"https://example.org", data});
  await receive("", {data:{...data,id:"wrong"}});
  await receive("", {data:{...data,file:"not a blob"}});
  assert.equal(opened.length, 0);
  await receive("", {origin:"null",data});
  await receive("", {origin:"null",data});
  assert.deepEqual(opened, ["ABC"]);
  assert.deepEqual(sent[1].data, {type:"kafe-done", id, ok:true});
  assert.equal(messages.size, 0);
  assert.equal(win.opener, null);
});

test("a portable page contains a fully editable, checksum-protected teacher project without markup from the session", async () => {
  const s = newSession("Bord 3");
  s.duration = 10;
  s.people = [{id:"A", name:"</script><b>Test</b>", history:[], drawings:[],
    offset:0, end:10, blob:new Blob([new Uint8Array(1024 * 1024)], {type:"video/webm"})}];
  s.edit = {start:0, end:10, clips:[], cuts:[initialShot(s.people)], layout:initialLayout(s)};
  s.assessment = newAssessment(s);
  s.notes.push({person:"A",t:3,text:"Privat notat"});
  const project = await encodeProject(s);
  const html = await browserProject(project);
  const text = await html.text();
  assert.ok(!text.includes(s.people[0].name) && !text.includes("Privat notat"));
  assert.ok(text.includes("https://hrafnir.github.io/fortellerom/kafe.html"));
  const binary = await extractHtmlProject(html);
  const restored = await decodeSession(binary);
  assert.deepEqual(restored.notes, s.notes);
  assert.deepEqual(restored.assessment, s.assessment);
  assert.equal(restored.people[0].name, s.people[0].name);
  const damaged = new Blob([text.replace("A".repeat(24), "B"+"A".repeat(23))]);
  await assert.rejects(async () => decodeSession(await extractHtmlProject(damaged)), /kontrollsum/);
});
