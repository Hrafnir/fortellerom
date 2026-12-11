export const MIN_DB = -24;
export const MAX_DB = 12;

export function validGain(db) {
  return Number.isInteger(db) && db >= MIN_DB && db <= MAX_DB;
}

// A decibel setting is an amplitude ratio. Keep the mic gate separate from
// its level, so a muted track never leaks into another student's recording.
export function micLevel(person, audible) {
  if (!audible) return 0;
  return validGain(person.gainDb) ? 10 ** (person.gainDb / 20) : 1;
}

export function updateGain(source, audible, now, settings = source.p) {
  const level = micLevel(settings, audible);
  if (source.level === level) return;
  const param = source.gain.gain;
  param.cancelScheduledValues(now);
  if (level && source.level) {
    // Follow live slider movements without introducing abrupt steps.
    param.setTargetAtTime(level, now, 0.008);
  } else {
    param.setValueAtTime(level, now);
  }
  source.level = level;
}
