import assert from "node:assert/strict";
import { test } from "node:test";
import { distanceToBoundaryMeters, type CommuneGeometry } from "./geometry.ts";

const square: CommuneGeometry = {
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

test("calcule la distance et indique si la position est dans le polygone", () => {
  const result = distanceToBoundaryMeters(
    { longitude: 0.5, latitude: 0.5 },
    square,
  );
  assert.equal(result.inside, true);
  assert.ok(result.distance > 55_000 && result.distance < 56_000);
});

test("reconnaît une position sur la limite comme étant dans le polygone", () => {
  const result = distanceToBoundaryMeters(
    { longitude: 0, latitude: 0.5 },
    square,
  );
  assert.equal(result.inside, true);
  assert.ok(result.distance < 0.01);
});

test("respecte les trous d’un polygone", () => {
  const withHole: CommuneGeometry = {
    type: "Polygon",
    coordinates: [
      square.coordinates[0]!,
      [
        [0.4, 0.4],
        [0.6, 0.4],
        [0.6, 0.6],
        [0.4, 0.6],
        [0.4, 0.4],
      ],
    ],
  };
  const result = distanceToBoundaryMeters(
    { longitude: 0.5, latitude: 0.5 },
    withHole,
  );
  assert.equal(result.inside, false);
  assert.ok(result.distance > 11_000 && result.distance < 12_000);
});

test("rejette une position GPS hors limites", () => {
  assert.throws(
    () => distanceToBoundaryMeters({ longitude: 181, latitude: 0 }, square),
    /position GPS reçue est invalide/,
  );
});
