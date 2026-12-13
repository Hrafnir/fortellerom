import test from "node:test";
import assert from "node:assert/strict";
import { gridPosition, quarterGridPosition } from "../docs/kafe-ruter.js";
import { endpoints, geometryAnchors, lineBetween, nearestAnchor } from "../docs/kafe-geometri.js";
import { regularPolygon } from "../docs/kafe-regulaer.js";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { placed, inView } from "../docs/kafe-plan.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { encodeBoard, decodeBoard } from "../docs/tavle-fil.js";
import { resizeRegular } from "../docs/kafe-mangekant.js";

const base = { image: "ark", kind: "shape", angle: 0, t: 0, color: "#234567", flip: false, reverse: false };
const shape = { ...base, object: "hus", form: "rect", x: 150, y: 100, w: 400, h: 350 };
const angle = { ...base, object: "v", form: "angle", x: 150, y: 100, w: 0, h: 0,
  sweep: 90, radius: 25, notes: { name: "A" }, angleLink: { shapeId: "hus", corner: 0 } };
const visible = (marks, moving) => visibleMarks(marks, "ark", Infinity, null, moving);
const find = marks => marks.find(m => m.form === "angle");
const where = m => [m.x, m.y];

test("drawing has four stops per cell with no drift after panning, maths keeps whole cells", () => {
  for (const x of [-1375, -50, 0, 1250]) {
    const xs = [0, 6, 13, 19, 25];
    for (let i = 0; i < xs.length; i++) {
      const view = { x: x - 57, y: -233 };
      const p = [57 + xs[i], 233 + i * 10];
      assert.deepEqual(quarterGridPosition(p[0]+1, p[1]-1, view), p);
      assert.deepEqual(quarterGridPosition(...p, view), p);
    }
  }
  for (const view of [{ x: -347, y: 337 }, { x: 25, y: -82 }]) {
    for (const v of [0, 1000]) {
      const [x, y] = quarterGridPosition(v, v, view, 620, 770);
      assert(x >= 0 && y >= 0 && x <= 620 && y <= 770);
      assert.deepEqual(quarterGridPosition(x, y, view, 620, 770), [x, y]);
    }
  }
  assert.deepEqual(gridPosition(119, 111), [125, 120]);
  assert.deepEqual(quarterGridPosition(119, 111), [119, 110]);
});

test("endpoints have priority over midpoints and the starting point cannot trap a short segment", () => {
  const line = { ...base, form: "line", object: "line", ...lineBetween([359, 106],[800,800]) };
  assert.deepEqual(nearestAnchor([shape, line], [350, 100]), [359, 106]);
  assert.deepEqual(nearestAnchor([shape, line], [350, 100], "line"), [350, 100]);
  assert.equal(nearestAnchor([line], [365, 106], null, [359, 106]), undefined);
  const rotated = { ...shape, y: 235, angle: 30 };
  const corners = geometryAnchors([rotated, rotated, line, { ...shape, card:{} }]).corners;
  assert.deepEqual(corners, [...endpoints(rotated), ...endpoints(line)]);
  assert.deepEqual(geometryAnchors([{ ...shape, form: "oval" }]).corners.length, 4);
  assert.deepEqual(geometryAnchors([{ ...shape, x: -1000 }]).corners, []);
});

test("two angles follow a move during preview, seeking, undo, deletion and reloading", async () => {
  const other = { ...angle, object: "v2", x: 550, angle: 90, angleLink: { shapeId: "hus", corner: 1 } };
  const move = placed({ ...shape, x: 222, y: 269, angle: 45 }, { x: -415, y: 88 });
  const before = [shape,angle,other];
  const marks = [...before,move];
  const history = { selected: "ark", title: "Figurer", pages: [{ id: "ark", kind: "blank", title: "Ark", marks }] };
  const loaded = (await decodeBoard(await encodeBoard(history))).pages[0].marks;
  const expected = endpoints(inView(move)).slice(0,2);
  for (const list of [visible(before, move), visible(loaded)]) {
    assert.deepEqual(list.filter(m => m.form === "angle").map(a => where(inView(a))),expected);
  }
  const timeline = marks.map((m,t) => ({ ...m, t }));
  assert.deepEqual(where(find(visibleMarks(timeline, "ark", 2))), [150,100]);
  assert.deepEqual(where(find(visible([...marks, { image:"ark", t:0, kind:"undo" }]))), [150,100]);
  assert.deepEqual(visible([...marks,{...shape,removed:true}]), []);
  assert.deepEqual(where(angle), [150,100]);
  const { t, ...preview } = angle;
  assert.deepEqual(writingEntry(angle), preview);
});

test("legacy angles follow a matching historical corner, detached angles stay free", () => {
  const { angleLink, ...old } = angle;
  const move = { ...shape, x: 410 };
  assert.deepEqual(where(find(visible([shape,old,move]))), [410,100]);
  assert.deepEqual(where(find(visible([shape,{...old,angleLink:null},move]))), [150,100]);
  assert.equal(validMark({...angle,angleLink:{...angleLink,corner:-1}},[{id:"ark"}]),false);
  assert.equal(validMark({...shape,angleLink},[{id:"ark"}]),false);
});

test("regular side length survives resizing, writing and file import", async () => {
  const pentagon = { ...shape, ...regularPolygon(5,5,[500,500]), form: "polygon", regularSide: 5 };
  const smaller = { ...pentagon, ...resizeRegular(pentagon,3.75) };
  assert.equal(smaller.regularSide,3.75);
  assert.deepEqual(smaller.vertices,pentagon.vertices);
  assert.equal(writingEntry(smaller).regularSide,3.75);
  const project = { selected:"ark",title:"Demo",pages:[{ id:"ark", kind:"blank",title:"Ark",marks:[smaller] }] };
  assert.deepEqual(await decodeBoard(await encodeBoard(project)),project);
  assert.equal(validMark({...pentagon,regularSide:Infinity}, [{id:"ark"}]),false);
});
