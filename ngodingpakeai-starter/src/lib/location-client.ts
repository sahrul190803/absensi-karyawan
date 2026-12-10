import { haversineDistanceMeters } from "@/lib/geo";
import type { LocationSignals } from "@/lib/location-integrity";

export type PrecisePosition = {
  latitude: number;
  longitude: number;
  accuracy: number;
  signals: LocationSignals;
};

type Sample = {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  speed: number | null;
  mocked: boolean;
};

const isNative = (fn: unknown) => {
  if (typeof fn !== "function") return false;
  try {
    return Function.prototype.toString.call(fn).includes("[native code]");
  } catch {
    return false;
  }
};

const readMock = (position: GeolocationPosition) => {
  const bag = position as GeolocationPosition & {
    mocked?: boolean;
    mock?: boolean;
  };
  const coords = position.coords as GeolocationCoordinates & {
    mocked?: boolean;
    isMock?: boolean;
    mock?: boolean;
  };
  return Boolean(
    bag.mocked || bag.mock || coords.mocked || coords.isMock || coords.mock,
  );
};

const toSample = (position: GeolocationPosition): Sample => ({
  latitude: position.coords.latitude,
  longitude: position.coords.longitude,
  accuracy: position.coords.accuracy,
  altitude:
    typeof position.coords.altitude === "number"
      ? position.coords.altitude
      : null,
  speed: typeof position.coords.speed === "number" ? position.coords.speed : null,
  mocked: readMock(position),
});

const spreadMeters = (samples: Sample[]) => {
  let max = 0;
  for (let index = 0; index < samples.length; index += 1) {
    for (let next = index + 1; next < samples.length; next += 1) {
      max = Math.max(
        max,
        haversineDistanceMeters(
          samples[index].latitude,
          samples[index].longitude,
          samples[next].latitude,
          samples[next].longitude,
        ),
      );
    }
  }
  return Math.round(max * 100) / 100;
};

// Beberapa bacaan berakurasi tinggi, lalu dipakai yang paling presisi.
// Jendela singkat juga dipakai untuk melihat apakah titik membeku.
export function readPreciseLocation() {
  return new Promise<PrecisePosition>((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Perangkat tidak mendukung GPS."));
      return;
    }
    const native =
      isNative(navigator.geolocation.getCurrentPosition) &&
      isNative(navigator.geolocation.watchPosition);
    const samples: Sample[] = [];
    let settled = false;
    const started = Date.now();

    const finish = (error?: GeolocationPositionError) => {
      if (settled) return;
      navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timer);
      if (samples.length === 0) {
        settled = true;
        if (error?.code === 1) {
          reject(new Error("Izin lokasi ditolak."));
          return;
        }
        reject(new Error("GPS tidak mendapat titik lokasi."));
        return;
      }
      settled = true;
      const best = samples.reduce((left, right) =>
        left.accuracy <= right.accuracy ? left : right,
      );
      resolve({
        latitude: best.latitude,
        longitude: best.longitude,
        accuracy: best.accuracy,
        signals: {
          mocked: samples.some((sample) => sample.mocked),
          nativeGeolocation: native,
          sampleCount: samples.length,
          spreadMeters: spreadMeters(samples),
          altitude: best.altitude,
          speed: best.speed != null && best.speed >= 0 ? best.speed : null,
        },
      });
    };

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (samples.length < 8) samples.push(toSample(position));
        const best = samples.reduce((left, right) =>
          left.accuracy <= right.accuracy ? left : right,
        );
        const elapsed = Date.now() - started;
        if (
          samples.length >= 8 ||
          (elapsed >= 1200 && (samples.length >= 3 || best.accuracy <= 25))
        ) {
          finish();
        }
      },
      (error) => finish(error),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    const timer = window.setTimeout(() => finish(), 8000);
  });
}
