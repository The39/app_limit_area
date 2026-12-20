import { isCommuneGeometry, type CommuneGeometry } from "./geometry.ts";

const COMMUNE_API_URL = "https://geo.api.gouv.fr/communes";
const STORAGE_PREFIX = "commune-contour:";

type Commune = {
  name: string;
  geometry: CommuneGeometry;
};

type CommuneResult = {
  commune: Commune;
  fromCache: boolean;
  storageWarning: boolean;
};

type CommuneFeature = {
  geometry: unknown;
  properties?: { nom?: unknown };
};

function isCommune(value: unknown): value is Commune {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    "geometry" in value &&
    isCommuneGeometry(value.geometry)
  );
}

export async function fetchCommune(
  code: string,
  fetcher: typeof fetch = fetch,
  getStorage: () => Storage = () => localStorage,
): Promise<CommuneResult> {
  const query = new URLSearchParams({
    code,
    fields: "nom,code",
    format: "geojson",
    geometry: "contour",
  });

  let commune: Commune;
  try {
    const response = await fetcher(`${COMMUNE_API_URL}?${query}`);
    if (!response.ok)
      throw new Error(
        `L’API des communes répond avec le statut ${response.status}.`,
      );

    const result: unknown = await response.json();
    if (
      typeof result !== "object" ||
      result === null ||
      !("features" in result) ||
      !Array.isArray(result.features)
    ) {
      throw new Error("La réponse de l’API des communes est invalide.");
    }
    const feature = result.features[0] as CommuneFeature | undefined;
    if (!feature || !isCommuneGeometry(feature.geometry))
      throw new Error("Commune introuvable ou contour indisponible.");
    commune = {
      name:
        typeof feature.properties?.nom === "string"
          ? feature.properties.nom
          : code,
      geometry: feature.geometry,
    };
  } catch (networkError) {
    let cached: string | null;
    try {
      cached = getStorage().getItem(STORAGE_PREFIX + code);
    } catch {
      throw new Error(
        "Le contour est inaccessible et le stockage hors ligne est indisponible.",
      );
    }
    if (cached === null) throw networkError;
    let saved: unknown;
    try {
      saved = JSON.parse(cached);
    } catch {
      throw new Error("Le contour enregistré hors ligne est illisible.");
    }
    if (!isCommune(saved))
      throw new Error("Le contour enregistré hors ligne est invalide.");
    return { commune: saved, fromCache: true, storageWarning: false };
  }

  try {
    getStorage().setItem(STORAGE_PREFIX + code, JSON.stringify(commune));
    return { commune, fromCache: false, storageWarning: false };
  } catch {
    return { commune, fromCache: false, storageWarning: true };
  }
}
