import type { CommuneGeometry, Position } from "./geometry.ts";

const MAP_WIDTH = 360;
const MAP_HEIGHT = 230;
const MAP_PADDING = 24;
const MINIMUM_BOUNDS_SIZE = 0.0001;
const MAX_POSITION_MARGIN = 0.65;

type CommuneMapProps = {
  name: string;
  geometry: CommuneGeometry;
  position: Position | null;
  distance: number | null;
  inside: boolean | null;
};

type Point = { x: number; y: number };
type Bounds = { minX: number; maxX: number; minY: number; maxY: number };

function polygonsOf(geometry: CommuneGeometry): number[][][][] {
  return geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.coordinates;
}

function extendBounds(bounds: Bounds, point: Point): Bounds {
  return {
    minX: Math.min(bounds.minX, point.x),
    maxX: Math.max(bounds.maxX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxY: Math.max(bounds.maxY, point.y),
  };
}

function pointInExtendedBounds(point: Point, bounds: Bounds): boolean {
  const width = Math.max(bounds.maxX - bounds.minX, MINIMUM_BOUNDS_SIZE);
  const height = Math.max(bounds.maxY - bounds.minY, MINIMUM_BOUNDS_SIZE);
  return (
    point.x >= bounds.minX - width * MAX_POSITION_MARGIN &&
    point.x <= bounds.maxX + width * MAX_POSITION_MARGIN &&
    point.y >= bounds.minY - height * MAX_POSITION_MARGIN &&
    point.y <= bounds.maxY + height * MAX_POSITION_MARGIN
  );
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export default function CommuneMap({
  name,
  geometry,
  position,
  distance,
  inside,
}: CommuneMapProps) {
  const polygons = polygonsOf(geometry);
  const coordinates = polygons.flat(2);
  if (coordinates.length === 0) {
    return <p className="map-empty">Contour communal indisponible.</p>;
  }

  let minimumLatitude = Number.POSITIVE_INFINITY;
  let maximumLatitude = Number.NEGATIVE_INFINITY;
  for (const point of coordinates) {
    const latitude = point[1];
    if (typeof latitude !== "number") continue;
    minimumLatitude = Math.min(minimumLatitude, latitude);
    maximumLatitude = Math.max(maximumLatitude, latitude);
  }
  const centerLatitude =
    Number.isFinite(minimumLatitude) && Number.isFinite(maximumLatitude)
      ? (minimumLatitude + maximumLatitude) / 2
      : 0;
  const longitudeFactor = Math.max(
    Math.abs(Math.cos((centerLatitude * Math.PI) / 180)),
    0.05,
  );
  const project = (longitude: number, latitude: number): Point => ({
    x: longitude * longitudeFactor,
    y: -latitude,
  });

  const projectedCoordinates = coordinates.flatMap((point) => {
    const longitude = point[0];
    const latitude = point[1];
    return typeof longitude === "number" && typeof latitude === "number"
      ? [project(longitude, latitude)]
      : [];
  });

  if (projectedCoordinates.length === 0) {
    return <p className="map-empty">Contour communal indisponible.</p>;
  }

  let bounds: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  for (const point of projectedCoordinates) {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  }
  bounds = {
    minX: bounds.minX - MINIMUM_BOUNDS_SIZE / 2,
    maxX: bounds.maxX + MINIMUM_BOUNDS_SIZE / 2,
    minY: bounds.minY - MINIMUM_BOUNDS_SIZE / 2,
    maxY: bounds.maxY + MINIMUM_BOUNDS_SIZE / 2,
  };

  const projectedPosition = position
    ? project(position.longitude, position.latitude)
    : null;
  const positionInFrame =
    projectedPosition !== null &&
    pointInExtendedBounds(projectedPosition, bounds);
  if (positionInFrame) bounds = extendBounds(bounds, projectedPosition);

  const width = Math.max(bounds.maxX - bounds.minX, MINIMUM_BOUNDS_SIZE);
  const height = Math.max(bounds.maxY - bounds.minY, MINIMUM_BOUNDS_SIZE);
  const scale = Math.min(
    (MAP_WIDTH - MAP_PADDING * 2) / width,
    (MAP_HEIGHT - MAP_PADDING * 2) / height,
  );
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const toMapPoint = ({ x, y }: Point): Point => ({
    x: (x - centerX) * scale + MAP_WIDTH / 2,
    y: (y - centerY) * scale + MAP_HEIGHT / 2,
  });
  const toPath = (ring: number[][]): string =>
    ring
      .flatMap((coordinate, index) => {
        const [longitude, latitude] = coordinate;
        if (longitude === undefined || latitude === undefined) return [];
        const point = toMapPoint(project(longitude, latitude));
        return [`${index === 0 ? "M" : "L"}${point.x},${point.y}`];
      })
      .concat("Z")
      .join(" ");
  const projectedMapPosition =
    projectedPosition === null ? null : toMapPoint(projectedPosition);
  const mapPosition =
    projectedMapPosition === null
      ? null
      : positionInFrame
        ? projectedMapPosition
        : {
            x: clamp(
              projectedMapPosition.x,
              MAP_PADDING,
              MAP_WIDTH - MAP_PADDING,
            ),
            y: clamp(
              projectedMapPosition.y,
              MAP_PADDING,
              MAP_HEIGHT - MAP_PADDING,
            ),
          };
  const arrowAngle =
    projectedPosition !== null && mapPosition !== null && !positionInFrame
      ? (Math.atan2(
          mapPosition.x - MAP_WIDTH / 2,
          MAP_HEIGHT / 2 - mapPosition.y,
        ) *
          180) /
        Math.PI
      : 0;

  return (
    <>
      <div className="commune-map">
        <svg
          className="commune-map-svg"
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          role="img"
          aria-label={`Carte du contour de ${name}${position ? " et de votre position GPS" : ""}`}
        >
          <title>
            Contour communal de {name}
            {position ? " et position GPS" : ""}
          </title>
          <path
            className="map-grid"
            d={`M0 ${MAP_HEIGHT / 2}H${MAP_WIDTH}M${MAP_WIDTH / 2} 0V${MAP_HEIGHT}`}
          />
          {polygons.map((polygon, polygonIndex) => (
            <path
              className="commune-outline"
              d={polygon.map(toPath).join(" ")}
              fillRule="evenodd"
              key={polygonIndex}
            />
          ))}
          {mapPosition && positionInFrame && (
            <>
              <circle
                className="person-position-halo"
                cx={mapPosition.x}
                cy={mapPosition.y}
                r="12"
              />
              <circle
                className="person-position"
                cx={mapPosition.x}
                cy={mapPosition.y}
                r="6"
              />
            </>
          )}
          {mapPosition && !positionInFrame && (
            <path
              className="person-position person-position-arrow"
              d="M0 -9L7 7L0 4L-7 7Z"
              transform={`translate(${mapPosition.x} ${mapPosition.y}) rotate(${arrowAngle})`}
            />
          )}
        </svg>
        <span className="map-name">{name}</span>
      </div>
      <div className="map-legend" aria-live="polite">
        <span className="map-legend-item">
          <span className="map-legend-swatch commune-swatch" />
          Limite de la commune
        </span>
        <span className="map-legend-item">
          <span className="map-legend-swatch person-swatch" />
          {position
            ? positionInFrame
              ? "Votre position"
              : "Votre direction · hors cadre"
            : "Position GPS en attente"}
        </span>
      </div>
      <div className="map-status">
        <span>
          {inside === null
            ? "En attente de position"
            : inside
              ? "Vous êtes dans la commune"
              : "Vous êtes hors de la commune"}
        </span>
        <span>
          Distance à la limite :{" "}
          {distance === null ? "--" : `${Math.round(distance)} m`}
        </span>
      </div>
    </>
  );
}
