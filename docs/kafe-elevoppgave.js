// A table may have been opened before the teacher published the assignment.
// Only advance the revision after all its pictures have reached the board.
export function watchTask(
  room,
  fetchTask,
  showTask,
  { feedback, status, retry },
) {
  if (!room || !Object.hasOwn(room, "taskRevision")) return;
  let revision = null,
    timer,
    busy = false,
    closed = false;
  function schedule() {
    timer = setTimeout(refresh, 12000);
  }
  async function refresh() {
    if (closed || busy) return;
    clearTimeout(timer);
    busy = true;
    if ((!revision && room.taskRevision) || !retry.hidden) {
      feedback.hidden = false;
      status.textContent = "Henter oppgaven og bildene fra læreren …";
      retry.hidden = true;
    }
    try {
      const next = await fetchTask(room, revision);
      if (closed) return;
      if (next) {
        showTask(next);
        revision = next.revision;
      }
      feedback.hidden = true;
      status.textContent = "";
    } catch {
      if (closed) return;
      feedback.hidden = false;
      status.textContent =
        "Kunne ikke hente oppgaven fra læreren. Du kan fortsette mens vi prøver igjen.";
      retry.hidden = false;
    } finally {
      busy = false;
      if (!closed) schedule();
    }
  }
  retry.onclick = refresh;
  if (room.taskRevision) refresh();
  else schedule();
  return () => {
    closed = true;
    clearTimeout(timer);
    retry.onclick = null;
    feedback.hidden = true;
  };
}

export function showPrompt(prompt, plan) {
  prompt.previousElementSibling.textContent =
    plan.task || plan.images.length
      ? "Oppgaven fra læreren"
      : "Bilder og tavle";
  prompt.textContent =
    plan.task ||
    (plan.images.some(i => i.sheet)
      ? "Åpne regnetavlen fra læreren. Legg inn ett regnetrinn om gangen og forklar hva dere gjør."
      : plan.images.length
        ? "Velg et bilde fra læreren eller bruk den blanke tavlen."
        : "Velg bilder til samtalen, eller bruk den blanke tavlen.");
}

export function updateTask(plan, { task, images }, session, time) {
  const previous = plan.task;
  const hidden = new Set(plan.images.filter((i) => i.hidden).map((i) => i.id));
  plan.task = task || undefined;
  plan.images = images.map((item) =>
    hidden.has(item.id) ? { ...item, hidden: true } : item,
  );
  if (!session || previous === plan.task) return;
  if (!session.task) session.task = plan.task;
  else if (session.messages.length < 250)
    session.messages.push({
      t: time,
      text: plan.task?.slice(0, 400) || "Oppgaveteksten er fjernet.",
    });
}

// Keep backgrounds referenced by the timeline even after the teacher replaces
// the task or a pupil hides a picture, in both shared and separate recordings.
export function recordingImages({ images, people: [person] }, available) {
  const used = new Set(
    [...person.history, ...person.drawings].map((cue) => cue.image),
  );
  return [
    ...images.filter((i) => used.has(i.id) && !available.has(i.id)),
    ...Array.from(available.values(), ({ id, title, blob }) => ({
      id,
      title,
      blob,
    })),
  ];
}
