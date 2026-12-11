import { isCodePart, readConversationCode } from "./kafe-samtalekode.js?v=sky2";

const $ = (id) => document.getElementById(id);

export function setupCodePair(invite, instructions) {
  const first = $("classCode"),
    second = $("groupCode");
  if (invite) [first.value, second.value] = invite.code.split("-");

  function advance(field) {
    if (field === first) {
      second.focus();
      second.select();
    } else if (!$("name").value) $("name").focus();
  }
  function showHint() {
    const invalid = [first, second].find(
      (field) => field.value.length === 4 && !isCodePart(field.value),
    );
    $("joinHelp").textContent = invalid
      ? invalidPartMessage(invalid)
      : instructions;
  }
  for (const field of [first, second]) {
    field.oninput = () => {
      const cursor = field.selectionStart;
      field.value = field.value.toUpperCase();
      field.setSelectionRange(cursor, cursor);
      showHint();
      if (isCodePart(field.value) && cursor === 4) advance(field);
    };
    field.onpaste = (event) => {
      const text = event.clipboardData
        .getData("text")
        .toUpperCase()
        .replace(/[-\s]/g, "");
      if (text.length < 4) return;
      event.preventDefault();
      if (text.length === 8) {
        first.value = text.slice(0, 4);
        second.value = text.slice(4);
        if (isCodePart(first.value) && isCodePart(second.value))
          advance(second);
      } else if (text.length === 4) {
        field.value = text;
        if (isCodePart(text)) advance(field);
      } else {
        $("joinHelp").textContent =
          "Lim inn fire tegn i hvert felt, eller begge kodene samlet.";
        return;
      }
      showHint();
    };
  }
  second.onkeydown = (event) => {
    if (event.key === "Backspace" && !second.value) {
      event.preventDefault();
      first.focus();
      first.setSelectionRange(first.value.length, first.value.length);
    }
  };
}

function invalidPartMessage(field) {
  const label = field.id === "classCode" ? "Klassekoden" : "Bordkoden";
  return label + " skal ha fire tegn. Vi bruker ikke 0, 1, I eller O.";
}

export function readCodePair() {
  const first = $("classCode"),
    second = $("groupCode");
  if (!isCodePart(first.value) || !isCodePart(second.value)) {
    const field = !isCodePart(first.value) ? first : second;
    field.focus();
    field.select();
    throw Error(invalidPartMessage(field));
  }
  const conversation = readConversationCode(first.value + second.value);
  if (!conversation) {
    second.focus();
    second.select();
    throw Error(
      "Kodene passer ikke sammen. Sjekk klassekoden først, så bordkoden.",
    );
  }
  return conversation;
}
