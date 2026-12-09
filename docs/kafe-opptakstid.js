import { clock } from "./project.js";

export function recordingClock(element, elapsed) {
  const value = element.querySelector('[role="timer"]');
  let timer;
  function show(seconds) {
    const text = clock(seconds).padStart(5, "0");
    if (value.textContent !== text) value.textContent = text;
  }
  function refresh() {
    clearTimeout(timer);
    const seconds = elapsed();
    show(seconds);
    if (!document.hidden)
      timer = setTimeout(refresh, Math.ceil((1 - (seconds % 1)) * 1000));
  }
  return {
    start() {
      element.classList.add("counting");
      document.addEventListener("visibilitychange", refresh);
      refresh();
    },
    stop(seconds) {
      document.removeEventListener("visibilitychange", refresh);
      clearTimeout(timer);
      element.classList.remove("counting");
      show(seconds);
    },
  };
}
