import test from "node:test";
import assert from "node:assert/strict";
import { lessonTimeline, sequence } from "../docs/tavle-tidslinje.js";
import { makeFormula, lineBreakBefore } from "../docs/kafe-regning.js";
import { inView, placed } from "../docs/kafe-plan.js";

test("student playback follows the chosen order, including a repeated clip", () => {
  const film = sequence([{ start:5, end:8 }, { start:1, end:2 }, { start:5, end:7 }]);
  assert.equal(film.duration,6);
  assert.deepEqual([-1,0,1,3,3.5,4,5,6,7].map(t=>film.locate(t).time),[5,5,6,1,1.5,5,6,7,7]);
  assert.equal(film.position(1.7),3.7);
  assert.equal(film.position(5.5),0.5);
  assert.equal(film.position(4),0);
});

test("timed copies survive returning to a page and new drafts do not leak across pages", () => {
  const pages = ["first","second","never"].map(id => ({id,title:id,kind:"blank",marks:[]}));
  const text = {kind:"text", t:0, image:"second", color:"#285371", text:"Forberedt",x:33,y:33};
  pages[1].marks.push(text);
  const timeline = lessonTimeline({ title:"Timen",pages,selected:"first" });
  const writing = {kind:"math",text:"3+4",x:52,y:100,image:"first",color:"#225678"};
  timeline.writing(writing,1);
  timeline.writing({...writing},1.2);
  timeline.visit(pages[1],2);
  timeline.visit(pages[0],4);
  timeline.visit(pages[1],6);
  const s = timeline.finish({duration:7,blob:new Blob(["audio"],{type:"audio/webm"})});
  const p = s.people[0];
  assert.deepEqual(s.images.map(i=>i.id),["first","second"]);
  assert.deepEqual(p.drawings,[{...text,t:2}]);
  assert.equal(text.t,0);
  assert.deepEqual(p.drafts,[{t:1,entry:writing},{t:2,entry:null}]);
  assert.equal(s.edit.cuts[0].boardFront,true);
});

test("a formula near the edge can slide into view without changing its size or world coordinates", () => {
  const ctx = {save(){},restore(){},measureText(text){return {width:text.length*16}}};
  const settings = {row:180, left:824, text:"x^2+16=80│-16",color:"#285371"};
  const reference = makeFormula(ctx,[],{...settings,left:24});
  let dx;
  assert.throws(()=>makeFormula(ctx,[],settings), e => {
    dx = e.panBy;
    return dx>0 && dx%25===0;
  });
  const after = makeFormula(ctx,[],{...settings,left:settings.left-dx});
  assert.deepEqual(after.widths,reference.widths);
  assert.equal(inView(placed(after,{x:dx,y:0})).x,settings.left);
  assert.ok(after.x+after.w<=986);
});

test("soft wrapping keeps fractions, grouped factors and negative powers together", () => {
  const text = "x^2+16=80+(x-4)/(x+2)^-3";
  assert.equal(lineBreakBefore(text),text.indexOf("+("));
  for (const piece of ["-3,5","(x+2)(x-4)","x^-12","1/-2"]) assert.equal(lineBreakBefore(piece),-1);
});
