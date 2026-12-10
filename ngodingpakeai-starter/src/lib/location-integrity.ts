import { haversineDistanceMeters } from "@/lib/geo";

export type LocationSignals = {
  mocked: boolean;
  nativeGeolocation: boolean;
  sampleCount: number;
  spreadMeters: number;
  altitude: number | null;
  speed: number | null;
};

export type PreviousFix = {
  latitude: number;
  longitude: number;
  at: Date;
};

const JUMP_WINDOW_MS = 10 * 60 * 1000;
const JUMP_DISTANCE_M = 30_000;

// Sinyal yang cukup kuat untuk menolak absensi. Titik di dalam radius yang
// dipasok sistem operasi sebagai GPS asli tidak bisa dibedakan dari HP yang
// memang berada di kantor; yang ditolak di sini adalah suntikan skrip,
// titik beku khas aplikasi peta palsu, lompatan yang tidak mungkin, dan
// akurasi desktop yang terlalu sempurna.
export function spoofReasons(input: {
  latitude: number;
  longitude: number;
  accuracy: number;
  os?: string;
  signals?: LocationSignals;
  previous?: PreviousFix | null;
  now: Date;
}) {
  const reasons: string[] = [];
  if (!(input.accuracy > 0)) reasons.push("zero-accuracy");
  if (Math.abs(input.latitude) < 0.01 && Math.abs(input.longitude) < 0.01) {
    reasons.push("null-island");
  }

  const signals = input.signals;
  if (signals?.mocked) reasons.push("mock-flag");
  if (signals && signals.nativeGeolocation === false) reasons.push("hooked-api");
  if (
    signals &&
    signals.sampleCount >= 3 &&
    signals.spreadMeters < 0.5 &&
    input.accuracy <= 1.5
  ) {
    reasons.push("static-pin");
  }

  const os = input.os ?? "";
  const desktop = /windows|macos|linux/i.test(os);
  const phone = /android|ios/i.test(os);
  if (desktop && !phone && input.accuracy <= 8) reasons.push("desktop-pin");

  const previous = input.previous;
  if (
    previous &&
    input.now.getTime() - previous.at.getTime() >= 0 &&
    input.now.getTime() - previous.at.getTime() < JUMP_WINDOW_MS
  ) {
    const distance = haversineDistanceMeters(
      previous.latitude,
      previous.longitude,
      input.latitude,
      input.longitude,
    );
    if (distance > JUMP_DISTANCE_M) reasons.push("impossible-jump");
  }

  return reasons;
}
