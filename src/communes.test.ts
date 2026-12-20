import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchCommune,
  listSavedCommunes,
  preloadedCommunes,
  readSavedCommune,
} from "./communes.ts";

const geometry = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
  ],
};

function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => Array.from(entries.keys())[index] ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

const offline: typeof fetch = async () => {
  throw new TypeError("Hors ligne");
};

test("enregistre un contour valide et le retrouve hors ligne par code", async () => {
  const storage = memoryStorage();
  const online: typeof fetch = async () =>
    Response.json({
      features: [{ geometry, properties: { nom: "Exemple" } }],
    });

  const loaded = await fetchCommune("75056", online, () => storage);
  assert.equal(loaded.fromCache, false);
  assert.equal(loaded.storageWarning, false);
  const saved = await fetchCommune("75056", offline, () => storage);
  assert.equal(saved.fromCache, true);
  assert.deepEqual(saved.commune, loaded.commune);
  assert.deepEqual(listSavedCommunes(storage), {
    communes: [{ code: "75056", name: "Exemple" }],
    invalidEntries: false,
  });
  assert.deepEqual(readSavedCommune("75056", storage), loaded.commune);
  await assert.rejects(
    fetchCommune("75057", offline, () => storage),
    /Hors ligne/,
  );
});

test("les trois communes demandées ont un contour préchargé", () => {
  assert.deepEqual(
    preloadedCommunes.map(({ code, name }) => ({ code, name })),
    [
      { code: "38389", name: "Saint-Georges-d'Espéranche" },
      { code: "25176", name: "Courvières" },
      { code: "39013", name: "Arbois" },
    ],
  );
  assert.ok(
    preloadedCommunes.every((item) => item.geometry.coordinates.length),
  );
});

test("ne remplace pas un contour enregistré par une réponse invalide", async () => {
  const storage = memoryStorage();
  const online: typeof fetch = async () =>
    Response.json({ features: [{ geometry, properties: { nom: "Exemple" } }] });
  await fetchCommune("75056", online, () => storage);
  const invalid: typeof fetch = async () => Response.json({ features: [] });
  const saved = await fetchCommune("75056", invalid, () => storage);
  assert.equal(saved.fromCache, true);
  assert.equal(saved.commune.name, "Exemple");
});

test("signale un stockage indisponible sans empêcher le chargement en ligne", async () => {
  const online: typeof fetch = async () =>
    Response.json({ features: [{ geometry }] });
  const unavailable = () => {
    throw new Error("Stockage indisponible");
  };
  const result = await fetchCommune("75056", online, unavailable);
  assert.equal(result.storageWarning, true);
  await assert.rejects(
    fetchCommune("75056", offline, unavailable),
    /stockage hors ligne est indisponible/,
  );
});

test("rejette un contour enregistré corrompu", async () => {
  const storage = memoryStorage();
  storage.setItem("commune-contour:75056", '{"name":"Exemple"}');
  await assert.rejects(
    fetchCommune("75056", offline, () => storage),
    /contour enregistré hors ligne est invalide/,
  );
  assert.deepEqual(listSavedCommunes(storage), {
    communes: [],
    invalidEntries: true,
  });
});

test("signale les erreurs d’accès au stockage pendant la lecture de la liste", () => {
  const storage = memoryStorage();
  storage.setItem("commune-contour:75056", "{}");
  storage.getItem = () => {
    throw new Error("Stockage indisponible");
  };
  assert.throws(() => listSavedCommunes(storage), /Stockage indisponible/);
});
