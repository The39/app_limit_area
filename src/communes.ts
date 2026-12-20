import { isCommuneGeometry, type CommuneGeometry } from "./geometry.ts";
import preloadedData from "./communes-preloaded.json" with { type: "json" };

const COMMUNE_API_URL = "https://geo.api.gouv.fr/communes";
const STORAGE_PREFIX = "commune-contour:";

export type Commune = {
  name: string;
  geometry: CommuneGeometry;
};

export type CommuneChoice = {
  code: string;
  name: string;
};

export const preloadedCommunes: (Commune & CommuneChoice)[] = preloadedData.map(
  (item) => {
    if (!isCommuneGeometry(item.geometry))
      throw new Error(`Le contour préchargé de ${item.name} est invalide.`);
    return { code: item.code, name: item.name, geometry: item.geometry };
  },
);

type CommuneResult = {
  commune: Commune;
  fromCache: boolean;
  storageWarning: boolean;
};

type CommuneFeature = {
  geometry: unknown;
  properties?: { nom?: unknown };
};

class SavedContourError extends Error {}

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

export function readSavedCommune(
  code: string,
  storage: Storage = localStorage,
): Commune | null {
  const cached = storage.getItem(STORAGE_PREFIX + code);
  if (cached === null) return null;
  let saved: unknown;
  try {
    saved = JSON.parse(cached);
  } catch {
    throw new SavedContourError(
      "Le contour enregistré hors ligne est illisible.",
    );
  }
  if (!isCommune(saved))
    throw new SavedContourError(
      "Le contour enregistré hors ligne est invalide.",
    );
  return saved;
}

export function listSavedCommunes(storage: Storage = localStorage): {
  communes: CommuneChoice[];
  invalidEntries: boolean;
} {
  const communes: CommuneChoice[] = [];
  let invalidEntries = false;
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(STORAGE_PREFIX)) continue;
    const code = key.slice(STORAGE_PREFIX.length);
    if (!/^[0-9A-Z]{5}$/.test(code)) {
      invalidEntries = true;
      continue;
    }
    let commune: Commune | null;
    try {
      commune = readSavedCommune(code, storage);
    } catch (error) {
      if (!(error instanceof SavedContourError)) throw error;
      invalidEntries = true;
      continue;
    }
    if (commune) communes.push({ code, name: commune.name });
  }
  return { communes, invalidEntries };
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
    let storage: Storage;
    try {
      storage = getStorage();
    } catch {
      throw new Error(
        "Le contour est inaccessible et le stockage hors ligne est indisponible.",
      );
    }
    let saved: Commune | null;
    try {
      saved = readSavedCommune(code, storage);
    } catch (error) {
      if (error instanceof SavedContourError) throw error;
      throw new Error(
        "Le contour est inaccessible et le stockage hors ligne est indisponible.",
      );
    }
    if (saved === null) throw networkError;
    return { commune: saved, fromCache: true, storageWarning: false };
  }

  try {
    getStorage().setItem(STORAGE_PREFIX + code, JSON.stringify(commune));
    return { commune, fromCache: false, storageWarning: false };
  } catch {
    return { commune, fromCache: false, storageWarning: true };
  }
}
