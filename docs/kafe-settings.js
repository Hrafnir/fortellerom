export const AUDIO_RATE = 64000;
export const profiles = {
  360: { width: 640, rate: 350000 },
  480: { width: 854, rate: 550000 },
  720: { width: 1280, rate: 800000 },
};
export function cameraConstraints(height = 480) {
  const width = profiles[height].width;
  return {
    audio: { echoCancellation: true },
    video: {
      width: { ideal: width, max: width },
      height: { ideal: Number(height), max: Number(height) },
      frameRate: { ideal: 20, max: 24 },
    },
  };
}
export function videoRate(height, frame) {
  const profile = profiles[height];
  if (!frame || !(frame.width > 0 && frame.height > 0)) return profile.rate;
  const fraction = Math.min(
    1,
    (frame.width * frame.height) / (profile.width * height),
  );
  return Math.max(64000, Math.round(profile.rate * fraction));
}
export function recordingOptions(height, format = "auto", frame) {
  const types = {
    webm: ["video/webm;codecs=vp8,opus", "video/webm"],
    mp4: ["video/mp4"],
  };
  const choices = types[format] || [...types.webm, ...types.mp4];
  const mimeType = choices.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mimeType && format !== "auto")
    throw Error(
      "Denne nettleseren kan ikke ta opp i " +
        format.toUpperCase() +
        ". Bruk en annen nettleser eller velg automatisk filmformat for økten.",
    );
  return {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: videoRate(height, frame),
    audioBitsPerSecond: AUDIO_RATE,
  };
}
