export type Position = {
  longitude: number;
  latitude: number;
};

export type CommuneGeometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };

type Point = readonly number[];
type Ring = readonly Point[];
type Polygon = readonly Ring[];

const EARTH_RADIUS_METERS = 6_371_000;
const BOUNDARY_EPSILON = 1e-9;

function pointOnSegment(
  longitude: number,
  latitude: number,
  start: Point,
  end: Point,
): boolean {
  const [x1, y1] = start;
  const [x2, y2] = end;
  if (
    x1 === undefined ||
    y1 === undefined ||
    x2 === undefined ||
    y2 === undefined
  )
    return false;
  const deltaX = x2 - x1;
  const deltaY = y2 - y1;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;

  if (lengthSquared === 0)
    return Math.hypot(longitude - x1, latitude - y1) <= BOUNDARY_EPSILON;

  const projection =
    ((longitude - x1) * deltaX + (latitude - y1) * deltaY) / lengthSquared;
  const clampedProjection = Math.max(0, Math.min(1, projection));
  const closestLongitude = x1 + clampedProjection * deltaX;
  const closestLatitude = y1 + clampedProjection * deltaY;
  return (
    Math.hypot(longitude - closestLongitude, latitude - closestLatitude) <=
    BOUNDARY_EPSILON
  );
}

function pointInRing(longitude: number, latitude: number, ring: Ring): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  let previous = ring[ring.length - 1]!;

  for (const current of ring) {
    if (pointOnSegment(longitude, latitude, previous, current)) return true;
    const [x1, y1] = previous;
    const [x2, y2] = current;
    if (
      x1 !== undefined &&
      y1 !== undefined &&
      x2 !== undefined &&
      y2 !== undefined &&
      y1 > latitude !== y2 > latitude
    ) {
      const crossingLongitude = ((x2 - x1) * (latitude - y1)) / (y2 - y1) + x1;
      if (longitude < crossingLongitude) inside = !inside;
    }
    previous = current;
  }
  return inside;
}

function pointInPolygon(
  longitude: number,
  latitude: number,
  rings: Polygon,
): boolean {
  if (!rings[0] || !pointInRing(longitude, latitude, rings[0])) return false;
  return !rings.slice(1).some((hole) => pointInRing(longitude, latitude, hole));
}

function polygonsOf(geometry: CommuneGeometry): readonly Polygon[] {
  if (geometry.type === "Polygon") return [geometry.coordinates as Polygon];
  return geometry.coordinates;
}

export function distanceToBoundaryMeters(
  position: Position,
  geometry: CommuneGeometry,
): { distance: number; inside: boolean } {
  const { longitude, latitude } = position;
  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    longitude < -180 ||
    longitude > 180 ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new Error("La position GPS reçue est invalide.");
  }

  const polygons = polygonsOf(geometry);
  if (polygons.length === 0)
    throw new Error("Le contour de la commune est vide.");

  const longitudeScale =
    EARTH_RADIUS_METERS *
    Math.cos((latitude * Math.PI) / 180) *
    (Math.PI / 180);
  const latitudeScale = EARTH_RADIUS_METERS * (Math.PI / 180);
  let nearestDistance = Number.POSITIVE_INFINITY;
  let inside = false;

  for (const rings of polygons) {
    if (pointInPolygon(longitude, latitude, rings)) inside = true;
    for (const ring of rings) {
      if (ring.length < 2) continue;
      for (let index = 0; index < ring.length; index += 1) {
        const start = ring[index]!;
        const end = ring[(index + 1) % ring.length]!;
        const [startLongitude, startLatitude] = start;
        const [endLongitude, endLatitude] = end;
        if (
          startLongitude === undefined ||
          startLatitude === undefined ||
          endLongitude === undefined ||
          endLatitude === undefined
        ) {
          continue;
        }
        const startX = (startLongitude - longitude) * longitudeScale;
        const startY = (startLatitude - latitude) * latitudeScale;
        const endX = (endLongitude - longitude) * longitudeScale;
        const endY = (endLatitude - latitude) * latitudeScale;
        const segmentX = endX - startX;
        const segmentY = endY - startY;
        const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
        const fraction =
          segmentLengthSquared === 0
            ? 0
            : Math.max(
                0,
                Math.min(
                  1,
                  -(startX * segmentX + startY * segmentY) /
                    segmentLengthSquared,
                ),
              );
        const distance = Math.hypot(
          startX + fraction * segmentX,
          startY + fraction * segmentY,
        );
        nearestDistance = Math.min(nearestDistance, distance);
      }
    }
  }

  if (!Number.isFinite(nearestDistance))
    throw new Error("Le contour de la commune ne contient aucun segment.");
  return { distance: nearestDistance, inside };
}

export function isCommuneGeometry(value: unknown): value is CommuneGeometry {
  if (typeof value !== "object" || value === null || !("type" in value))
    return false;
  const geometry = value as { type: unknown; coordinates?: unknown };
  if (!Array.isArray(geometry.coordinates)) return false;
  if (geometry.type === "Polygon")
    return geometry.coordinates.every(
      (ring) =>
        Array.isArray(ring) &&
        ring.every(
          (point) =>
            Array.isArray(point) &&
            point.length >= 2 &&
            point.slice(0, 2).every(Number.isFinite),
        ),
    );
  if (geometry.type === "MultiPolygon")
    return geometry.coordinates.every(
      (polygon) =>
        Array.isArray(polygon) &&
        polygon.every(
          (ring) =>
            Array.isArray(ring) &&
            ring.every(
              (point) =>
                Array.isArray(point) &&
                point.length >= 2 &&
                point.slice(0, 2).every(Number.isFinite),
            ),
        ),
    );
  return false;
}
