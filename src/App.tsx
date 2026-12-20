import { useEffect, useRef, useState } from "react";
import {
  Geolocation,
  type CallbackID,
  type Position as CapacitorPosition,
} from "@capacitor/geolocation";
import { Capacitor } from "@capacitor/core";
import { Haptics } from "@capacitor/haptics";
import {
  distanceToBoundaryMeters,
  isCommuneGeometry,
  type CommuneGeometry,
  type Position,
} from "./geometry.ts";

const COMMUNE_API_URL = "https://geo.api.gouv.fr/communes";
const ALERT_DISTANCE_METERS = 30;
const ALERT_RESET_DISTANCE_METERS = 40;
const INSEE_CODE = /^[0-9A-Z]{5}$/;

type CommuneFeature = {
  geometry: unknown;
  properties?: { nom?: unknown };
};

type TrackingState = "stopped" | "starting" | "active";

async function fetchCommune(code: string): Promise<{
  name: string;
  geometry: CommuneGeometry;
}> {
  const query = new URLSearchParams({
    code,
    fields: "nom,code",
    format: "geojson",
    geometry: "contour",
  });
  const response = await fetch(`${COMMUNE_API_URL}?${query}`);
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
  const name =
    typeof feature.properties?.nom === "string" ? feature.properties.nom : code;
  return { name, geometry: feature.geometry };
}

function gpsPosition(position: CapacitorPosition): Position {
  return {
    longitude: position.coords.longitude,
    latitude: position.coords.latitude,
  };
}

function describeError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Une erreur inattendue est survenue.";
}

function describeGpsError(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    switch (error.code) {
      case 1:
        return "Autorisation de localisation refusée. Autorisez-la pour cette application dans les paramètres.";
      case 2:
        return "Position indisponible. Activez la localisation du téléphone et réessayez à l’extérieur.";
      case 3:
        return "Délai dépassé sans position. Vérifiez que la localisation est activée puis réessayez.";
    }
  }
  return describeError(error);
}

export default function App() {
  const [code, setCode] = useState("");
  const [commune, setCommune] = useState<{
    name: string;
    geometry: CommuneGeometry;
  } | null>(null);
  const [tracking, setTracking] = useState<TrackingState>("stopped");
  const [position, setPosition] = useState<Position | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [inside, setInside] = useState<boolean | null>(null);
  const [status, setStatus] = useState("Entrez le code INSEE d’une commune.");
  const [error, setError] = useState("");
  const [loadingCommune, setLoadingCommune] = useState(false);
  const watchId = useRef<CallbackID | null>(null);
  const alerting = useRef(false);

  useEffect(() => {
    return () => {
      if (watchId.current !== null) {
        void Geolocation.clearWatch({ id: watchId.current });
        watchId.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!commune || !position) return;
    try {
      const result = distanceToBoundaryMeters(position, commune.geometry);
      setDistance(result.distance);
      setInside(result.inside);
      setStatus(`Surveillance de ${commune.name}`);

      if (result.distance <= ALERT_DISTANCE_METERS && !alerting.current) {
        alerting.current = true;
        void Haptics.vibrate({ duration: 1000 }).catch(
          (hapticsError: unknown) => {
            setError(`Vibration indisponible : ${describeError(hapticsError)}`);
          },
        );
      } else if (result.distance >= ALERT_RESET_DISTANCE_METERS) {
        alerting.current = false;
      }
    } catch (calculationError) {
      setError(`Erreur de calcul : ${describeError(calculationError)}`);
    }
  }, [commune, position]);

  async function loadCommune(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    if (!INSEE_CODE.test(normalizedCode)) {
      setError("Saisissez un code INSEE de commune à 5 caractères.");
      return;
    }

    setLoadingCommune(true);
    setError("");
    setStatus("Recherche du contour officiel…");
    try {
      const loaded = await fetchCommune(normalizedCode);
      setCommune(loaded);
      setPosition(null);
      setAccuracy(null);
      setDistance(null);
      setInside(null);
      alerting.current = false;
      setStatus(`Commune chargée : ${loaded.name}`);
    } catch (loadError) {
      setError(
        `Impossible de charger la commune : ${describeError(loadError)}`,
      );
      setStatus("Vérifiez le code INSEE et votre connexion Internet.");
    } finally {
      setLoadingCommune(false);
    }
  }

  async function startTracking() {
    setError("");
    setTracking("starting");
    setPosition(null);
    setDistance(null);
    alerting.current = false;
    setStatus("Demande de l’autorisation GPS…");

    try {
      if (Capacitor.isNativePlatform()) {
        let permissions = await Geolocation.checkPermissions();
        if (
          permissions.location !== "granted" &&
          permissions.coarseLocation !== "granted"
        ) {
          permissions = await Geolocation.requestPermissions();
        }
        if (
          permissions.location !== "granted" &&
          permissions.coarseLocation !== "granted"
        ) {
          throw new Error("L’autorisation de localisation est nécessaire.");
        }
      }

      setStatus("Recherche de la position GPS…");
      const id = await Geolocation.watchPosition(
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
        (nextPosition, watchError) => {
          if (watchError) {
            setError(`Erreur GPS : ${describeGpsError(watchError)}`);
            return;
          }
          if (!nextPosition) return;
          setPosition(gpsPosition(nextPosition));
          setAccuracy(nextPosition.coords.accuracy);
          setError("");
        },
      );
      watchId.current = id;
      setTracking("active");
      setStatus("Recherche de la position GPS…");
    } catch (startError) {
      setTracking("stopped");
      setError(
        `Impossible de démarrer le GPS : ${describeGpsError(startError)}`,
      );
      setStatus("Autorisez la localisation puis réessayez.");
    }
  }

  async function stopTracking() {
    const id = watchId.current;
    watchId.current = null;
    setTracking("stopped");
    alerting.current = false;
    if (id !== null) {
      try {
        await Geolocation.clearWatch({ id });
      } catch (stopError) {
        setError(`Impossible d’arrêter le GPS : ${describeError(stopError)}`);
      }
    }
    setStatus("Suivi GPS arrêté.");
  }

  const validCode = INSEE_CODE.test(code.trim().toUpperCase());
  const distanceText = distance === null ? "--" : `${Math.round(distance)} m`;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark" aria-hidden="true">
          ⌖
        </div>
        <div>
          <p className="eyebrow">Surveillance GPS</p>
          <h1>Limites de commune</h1>
        </div>
      </header>

      <section className="intro">
        <p className="eyebrow">Repères de terrain</p>
        <h2>Restez attentif aux limites.</h2>
        <p>
          Une vibration vous avertit à l’approche du contour officiel de la
          commune sélectionnée.
        </p>
      </section>

      <section className="panel commune-panel">
        <div className="section-heading">
          <span className="step">01</span>
          <div>
            <p className="eyebrow">Commune à surveiller</p>
            <h2>{commune?.name ?? "Choisir une commune"}</h2>
          </div>
        </div>
        <form onSubmit={loadCommune}>
          <label htmlFor="insee-code">Code INSEE</label>
          <div className="input-row">
            <input
              id="insee-code"
              autoComplete="off"
              inputMode="text"
              maxLength={5}
              placeholder="Ex. 75056"
              value={code}
              onChange={(event) =>
                setCode(
                  event.target.value.replace(/[^0-9a-z]/gi, "").slice(0, 5),
                )
              }
              disabled={tracking !== "stopped" || loadingCommune}
            />
            <button
              className="button button-secondary"
              type="submit"
              disabled={!validCode || loadingCommune || tracking !== "stopped"}
            >
              {loadingCommune ? "Chargement…" : "Charger"}
            </button>
          </div>
          <p className="hint">
            Les contours proviennent de l’API officielle geo.api.gouv.fr.
          </p>
        </form>
      </section>

      <section className="panel tracking-panel" aria-live="polite">
        <div className="section-heading">
          <span className="step">02</span>
          <div>
            <p className="eyebrow">Suivi en direct</p>
            <h2>Distance à la limite</h2>
          </div>
        </div>
        <div
          className={`distance-display ${distance !== null && distance <= ALERT_DISTANCE_METERS ? "near" : ""}`}
        >
          <span className="distance-value">{distanceText}</span>
          <span className="distance-caption">
            {inside === null
              ? "En attente de position"
              : inside
                ? "Vous êtes dans la commune"
                : "Vous êtes hors de la commune"}
          </span>
        </div>
        <div className="status-row">
          <span className={`status-dot ${tracking === "active" ? "on" : ""}`} />
          <span>{status}</span>
        </div>
        {accuracy !== null && (
          <p className="accuracy">
            Précision GPS estimée : ±{Math.round(accuracy)} m
          </p>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        <button
          className={`button button-main ${tracking === "active" ? "button-stop" : ""}`}
          type="button"
          disabled={!commune || tracking === "starting"}
          onClick={() =>
            tracking === "active" ? void stopTracking() : void startTracking()
          }
        >
          <span aria-hidden="true">{tracking === "active" ? "■" : "◎"}</span>
          {tracking === "active"
            ? "Arrêter le suivi GPS"
            : tracking === "starting"
              ? "Connexion au GPS…"
              : "Démarrer le suivi GPS"}
        </button>
      </section>

      <footer>
        <span>Contours communaux officiels · estimation GPS</span>
        <span>Alerte à 30 m · réarmement à 40 m</span>
      </footer>
    </main>
  );
}
