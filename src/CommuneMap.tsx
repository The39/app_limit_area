import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import type { GeoJsonObject } from "geojson";
import type { CommuneGeometry, Position } from "./geometry.ts";

type CommuneMapProps = {
  name: string;
  geometry: CommuneGeometry;
  position: Position | null;
  distance: number | null;
  inside: boolean | null;
};

type CompassOrientationEvent = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
};

type CompassEventConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

function offsetPosition(
  position: Position,
  heading: number,
  distance: number,
): [number, number] {
  const radians = (heading * Math.PI) / 180;
  const north = distance * Math.cos(radians);
  const east = distance * Math.sin(radians);
  const latitude = position.latitude + (north / 6_378_137) * (180 / Math.PI);
  const longitude =
    position.longitude +
    (east / (6_378_137 * Math.cos((position.latitude * Math.PI) / 180))) *
      (180 / Math.PI);

  return [latitude, longitude];
}

export default function CommuneMap({
  name,
  geometry,
  position,
  distance,
  inside,
}: CommuneMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const communeLayerRef = useRef<L.GeoJSON | null>(null);
  const positionLayerRef = useRef<L.LayerGroup | null>(null);
  const initialPositionFitRef = useRef(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [compassEnabled, setCompassEnabled] = useState(false);
  const [compassError, setCompassError] = useState("");

  useEffect(() => {
    if (!compassEnabled) return;

    let headingReceived = false;
    const timeoutId = window.setTimeout(() => {
      if (headingReceived) return;
      setCompassError(
        "Aucun cap reçu. Vérifiez que la boussole et les capteurs sont disponibles.",
      );
      setCompassEnabled(false);
    }, 10_000);

    function updateHeading(event: DeviceOrientationEvent, isAbsolute = false) {
      const orientationEvent = event as CompassOrientationEvent;
      const compassHeading =
        typeof orientationEvent.webkitCompassHeading === "number"
          ? orientationEvent.webkitCompassHeading
          : (event.absolute || isAbsolute) && event.alpha !== null
            ? 360 - event.alpha
            : null;
      if (compassHeading === null || !Number.isFinite(compassHeading)) return;

      if (!headingReceived) {
        headingReceived = true;
        window.clearTimeout(timeoutId);
        setCompassError("");
      }
      setHeading(Math.round((compassHeading + 360) % 360));
    }

    function updateAbsoluteHeading(event: Event) {
      updateHeading(event as DeviceOrientationEvent, true);
    }

    window.addEventListener("deviceorientation", updateHeading);
    window.addEventListener("deviceorientationabsolute", updateAbsoluteHeading);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("deviceorientation", updateHeading);
      window.removeEventListener(
        "deviceorientationabsolute",
        updateAbsoluteHeading,
      );
    };
  }, [compassEnabled]);

  async function toggleCompass() {
    if (compassEnabled) {
      setCompassEnabled(false);
      setHeading(null);
      setCompassError("");
      return;
    }

    setCompassError("");
    if (typeof window.DeviceOrientationEvent === "undefined") {
      setCompassError("La boussole n’est pas disponible sur cet appareil.");
      return;
    }

    const orientationConstructor =
      window.DeviceOrientationEvent as CompassEventConstructor;
    try {
      if (orientationConstructor.requestPermission) {
        const permission = await orientationConstructor.requestPermission();
        if (permission !== "granted") {
          setCompassError(
            "Autorisez l’accès à l’orientation pour afficher le cap.",
          );
          return;
        }
      }

      setHeading(null);
      setCompassEnabled(true);
    } catch (permissionError) {
      setCompassError(
        permissionError instanceof Error
          ? `Accès à la boussole impossible : ${permissionError.message}`
          : "Accès à la boussole impossible. Vérifiez les autorisations de l’appareil.",
      );
    }
  }

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    mapRef.current = map;
    positionLayerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      communeLayerRef.current = null;
      positionLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    communeLayerRef.current?.remove();
    const communeLayer = L.geoJSON(geometry as GeoJsonObject, {
      style: {
        color: "#568b3f",
        weight: 2,
        opacity: 1,
        fillColor: "#568b3f",
        fillOpacity: 0.22,
        lineCap: "round",
        lineJoin: "round",
      },
    }).addTo(map);
    communeLayerRef.current = communeLayer;
    initialPositionFitRef.current = false;

    const communeBounds = communeLayer.getBounds();
    if (communeBounds.isValid()) {
      map.fitBounds(communeBounds, { padding: [18, 18], maxZoom: 15 });
    }
  }, [geometry]);

  useEffect(() => {
    const map = mapRef.current;
    const positionLayer = positionLayerRef.current;
    if (!map || !positionLayer) return;

    positionLayer.clearLayers();
    if (!position) {
      initialPositionFitRef.current = false;
      return;
    }

    const latLng: L.LatLngExpression = [position.latitude, position.longitude];
    if (heading !== null) {
      const base = offsetPosition(position, heading, 22);
      const tip = offsetPosition(position, heading, 34);
      const left = offsetPosition(
        { latitude: base[0], longitude: base[1] },
        heading - 90,
        7,
      );
      const right = offsetPosition(
        { latitude: base[0], longitude: base[1] },
        heading + 90,
        7,
      );
      L.polyline([latLng, base], {
        color: "#101914",
        weight: 7,
        opacity: 1,
        lineCap: "round",
      }).addTo(positionLayer);
      L.polygon([tip, left, right], {
        color: "#101914",
        weight: 2,
        fillColor: "#ffcf70",
        fillOpacity: 1,
        lineJoin: "round",
      }).addTo(positionLayer);
    }

    L.circle(latLng, {
      radius: 12,
      color: "#e53935",
      weight: 1,
      opacity: 0.45,
      fillColor: "#e53935",
      fillOpacity: 0.18,
    }).addTo(positionLayer);
    L.circleMarker(latLng, {
      radius: 6,
      color: "#101914",
      weight: 2,
      fillColor: "#e53935",
      fillOpacity: 1,
    }).addTo(positionLayer);

    if (!initialPositionFitRef.current) {
      initialPositionFitRef.current = true;
      const communeBounds = communeLayerRef.current?.getBounds();
      if (communeBounds?.isValid()) {
        communeBounds.extend(L.latLng(position.latitude, position.longitude));
        map.fitBounds(communeBounds, { padding: [24, 24], maxZoom: 16 });
      } else {
        map.setView(latLng, 16);
      }
    }
  }, [heading, position]);

  return (
    <>
      <div className="commune-map">
        <div
          ref={mapContainerRef}
          className="commune-map-leaflet"
          role="img"
          aria-label={`Carte du contour de ${name}${position ? " et de votre position GPS" : ""}`}
        />
        <span className="map-name">{name}</span>
        <button
          className="button button-secondary map-recenter"
          type="button"
          disabled={!position}
          onClick={() => {
            const map = mapRef.current;
            if (!map || !position) return;
            map.setView([position.latitude, position.longitude], map.getZoom());
          }}
        >
          Recentrer
        </button>
      </div>
      <div className="map-compass-controls">
        <button
          className="button button-secondary"
          type="button"
          onClick={() => void toggleCompass()}
        >
          {compassEnabled ? "Désactiver la boussole" : "Activer la boussole"}
        </button>
        <span role="status">
          {compassError ||
            (heading === null
              ? compassEnabled
                ? "En attente du cap du téléphone…"
                : "Orientation du téléphone désactivée"
              : `Cap du téléphone : ${heading}°`)}
        </span>
      </div>
      <div className="map-legend" aria-live="polite">
        <span className="map-legend-item">
          <span className="map-legend-swatch commune-swatch" />
          Limite de la commune
        </span>
        <span className="map-legend-item">
          <span className="map-legend-swatch person-swatch" />
          {position ? "Votre position" : "Position GPS en attente"}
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
