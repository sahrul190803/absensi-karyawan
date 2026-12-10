import { ApiError, withApiPermission } from "@/lib/api";
import { placeSearchSchema } from "@/validators/work-locations";

export const runtime = "nodejs";

type PhotonFeature = {
  properties?: {
    osm_type?: string;
    osm_id?: number;
    name?: string;
    street?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
  };
  geometry?: { coordinates?: [number, number] };
};

const PROVINCES: Record<string, string> = {
  java: "Jawa",
  "west java": "Jawa Barat",
  "central java": "Jawa Tengah",
  "east java": "Jawa Timur",
  "north sumatra": "Sumatera Utara",
  "south sumatra": "Sumatera Selatan",
  "west sumatra": "Sumatera Barat",
  "special region of yogyakarta": "DI Yogyakarta",
  yogyakarta: "DI Yogyakarta",
  banten: "Banten",
  bali: "Bali",
  lampung: "Lampung",
};

const localName = (value: string | undefined) => {
  if (!value) return undefined;
  return PROVINCES[value.toLowerCase()] ?? value;
};

const areaLine = (properties: NonNullable<PhotonFeature["properties"]>) => {
  const parts = [
    properties.street,
    properties.district,
    properties.city,
    localName(properties.state),
  ].filter((part): part is string => Boolean(part));
  const unique: string[] = [];
  for (const part of parts) {
    if (part === properties.name) continue;
    if (unique.some((item) => item.toLowerCase() === part.toLowerCase())) {
      continue;
    }
    unique.push(part);
  }
  return unique.slice(0, 3).join(", ");
};

export function GET(request: Request) {
  return withApiPermission(
    request,
    { workLocations: ["read-any"] },
    async () => {
      const input = placeSearchSchema.parse(
        Object.fromEntries(new URL(request.url).searchParams),
      );
      const params = new URLSearchParams({
        q: input.q,
        limit: "6",
        lang: "en",
        lat: String(input.latitude ?? -6.2),
        lon: String(input.longitude ?? 106.8),
        location_bias_scale: "0.8",
      });
      let payload: { features?: PhotonFeature[] };
      try {
        const response = await fetch(
          `https://photon.komoot.io/api/?${params}`,
          {
            headers: {
              Accept: "application/json",
              "User-Agent": "HadirkuLecarassa/1.0 (location search)",
            },
            signal: AbortSignal.timeout(8000),
            cache: "no-store",
          },
        );
        if (!response.ok) {
          throw new Error(`Place search returned ${response.status}`);
        }
        payload = (await response.json()) as { features?: PhotonFeature[] };
      } catch {
        throw new ApiError(
          502,
          "PLACE_SEARCH_FAILED",
          "Pencarian lokasi sedang tidak tersedia. Coba lagi sebentar lagi.",
        );
      }

      const seen = new Set<string>();
      const data = [];
      for (const feature of payload.features ?? []) {
        const [longitude, latitude] = feature.geometry?.coordinates ?? [];
        const properties = feature.properties;
        const name = properties?.name?.trim();
        if (
          !properties ||
          !name ||
          typeof latitude !== "number" ||
          typeof longitude !== "number"
        ) {
          continue;
        }
        const detail = areaLine(properties);
        const key = `${name.toLowerCase()}|${detail.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        data.push({
          id: `${properties.osm_type ?? "x"}:${properties.osm_id ?? data.length}`,
          name,
          detail,
          latitude,
          longitude,
        });
      }

      return Response.json({ data });
    },
  );
}
