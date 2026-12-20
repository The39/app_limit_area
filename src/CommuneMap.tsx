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

  function fitCommuneBounds() {
    const map = mapRef.current;
    const bounds = communeLayerRef.current?.getBounds();
    if (map && bounds?.isValid()) {
      map.fitBounds(bounds, { padding: [18, 18], maxZoom: 15 });
    }
  }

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
    map.createPane("headingArrowPane").style.zIndex = "410";
    map.createPane("positionDotPane").style.zIndex = "420";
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

    fitCommuneBounds();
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
      L.marker(latLng, {
        pane: "headingArrowPane",
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: "heading-arrow-icon",
          iconSize: [64, 64],
          iconAnchor: [32, 32],
          html: `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(${heading} 32 32)"><path d="M32 32V5M32 5 26 12M32 5 38 12" fill="none" stroke="#101914" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 32V5M32 5 26 12M32 5 38 12" fill="none" stroke="#ffcf70" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`,
        }),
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
      pane: "positionDotPane",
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
        <div className="map-controls">
          <button
            className="button button-secondary"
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
          <button
            className="button button-secondary"
            type="button"
            onClick={fitCommuneBounds}
          >
            Zoom initial
          </button>
        </div>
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
