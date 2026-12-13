import { writingEntry } from "./kafe-skriving.js?v=kd39";

// The notebook stays editable at t=0. A lesson owns a separate, immutable
// timeline and only captures pages the presenter actually visits.
export function lessonTimeline(project) {
  const images = [], visited = new Set();
  const teacher = {
    id: "teacher", name: "Lærer", offset: 0, gainDb: 0,
    history: [], drawings: [], drafts: [],
  };
  let previous = null;
  function writing(value, t) {
    const entry = writingEntry(value) ?? null;
    if (entry === previous || JSON.stringify(entry) === JSON.stringify(previous)) return;
    previous = entry;
    teacher.drafts.push({ t, entry });
  }
  function visit(page, t) {
    if (teacher.history.at(-1)?.image === page.id) return;
    writing(null, t);
    teacher.history.push({ t, image: page.id });
    if (visited.has(page.id)) return;
    visited.add(page.id);
    const { id, title, kind, image } = page;
    images.push({ id, title, kind, ...(image && { blob: image }) });
    for (const m of page.marks) teacher.drawings.push({ ...m, t });
  }
  visit(project.pages.find(p => p.id === project.selected), 0);
  return {
    visit, writing,
    mark(m) { teacher.drawings.push(m); },
    finish({ blob, duration }) {
      // A pen stroke is timestamped on press but committed on release.
      teacher.drawings.sort((a, b) => a.t - b.t);
      teacher.end = duration;
      teacher.blob = blob;
      const boardFront = !blob.type.startsWith("video/");
      const shot = { t: 0, focus: teacher.id, boardFront,
        boxes: [{ id: teacher.id, x: 0.755, y: 0.755, size: 0.22 }] };
      return {
        title: project.title.trim() || "Min gjennomgang", lesson: true,
        boardMode: "shared", images, duration, people: [teacher],
        edit: { start: 0, end: duration, clips: [], cuts: [shot],
          layout: { mode: "free", split: 0.7, sizes: [1] } },
      };
    },
  };
}

// In student mode the scrubber follows the edited film. A jump or a repeated
// clip maps back to the original board state, camera shot and voice.
export function sequence(ranges) {
  let duration = 0;
  const blocks = ranges.map(({ start, end }) => {
    const at = duration;
    duration += end - start;
    return { at, start, end };
  });
  function locate(seconds) {
    const t = Math.max(0, Math.min(seconds, duration));
    const block = blocks.findLast(b => b.at <= t);
    return { block, time: Math.min(block.end, block.start + (t - block.at)) };
  }
  function position(t) {
    const b = blocks.find(block => t >= block.start && t <= block.end);
    return b ? b.at + (t - b.start) : 0;
  }
  return { duration, locate, position, blocks };
}
