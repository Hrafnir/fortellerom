import assert from "node:assert/strict";
import test from "node:test";
import { deskNames, drawDeskNames } from "../docs/klasse-bordstatus.js";

test("assigned pupils are visible before joining and keep their seats, including equal names", () => {
  const table = { names: [" Ada ", "Bo", "Bo"] };
  assert.equal(deskNames(table), "Ada\nBo\nBo");
  assert.equal(deskNames(table, [{ name: "Annet navn" }]), "Ada\nBo\nBo");
  assert.deepEqual(table.names, [" Ada ", "Bo", "Bo"]);
});

test("unassigned tables show only valid names in current status reports", () => {
  assert.equal(deskNames({}), "");
  assert.equal(deskNames({ names: [] }, [{}, { name: " " }, { name: 4 },
    { name: "x".repeat(61) }, { name: "Ny elev" }]), "Ny elev");
});

test("hiding names clears the tile and projector, even on fresh status updates", (t) => {
  const desk = {}, screen = {}, toggle = { checked: true };
  const nodes = {
    showDeskNames: toggle,
    deskTile2: { querySelector: () => desk },
    screenNames2: screen,
  };
  const previous = globalThis.document;
  globalThis.document = { getElementById: id => nodes[id] };
  t.after(() => {
    if (!previous) delete globalThis.document;
    else globalThis.document = previous;
  });
  for (const [checked, value] of [[true, "Ada"], [false, ""], [false, ""], [true, "Ada"]]) {
    toggle.checked = checked;
    drawDeskNames({ number: 2 }, [{ name: "Ada" }]);
    assert.equal(desk.textContent, value);
    assert.equal(screen.textContent, value);
  }
});
