import { useEffect, useRef } from "react";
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
  }, [position]);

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
