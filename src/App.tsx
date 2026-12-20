import { useEffect, useRef, useState } from "react";
import {
  Geolocation,
  type CallbackID,
  type Position as CapacitorPosition,
} from "@capacitor/geolocation";
import { Capacitor } from "@capacitor/core";
import { Haptics } from "@capacitor/haptics";
import { registerSW } from "virtual:pwa-register";
import CommuneMap from "./CommuneMap.tsx";
import {
  fetchCommune,
  listSavedCommunes,
  preloadedCommunes,
  readSavedCommune,
  type Commune,
  type CommuneChoice,
} from "./communes.ts";
import { distanceToBoundaryMeters, type Position } from "./geometry.ts";

const ALERT_DISTANCE_METERS = 30;
const ALERT_RESET_DISTANCE_METERS = 40;
const INSEE_CODE = /^[0-9A-Z]{5}$/;

type TrackingState = "stopped" | "starting" | "active";

function CommuneSelector({
  selectedCode,
  savedCommunes,
  disabled,
  onSelect,
}: {
  selectedCode: string;
  savedCommunes: CommuneChoice[];
  disabled: boolean;
  onSelect: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const search = useRef({ text: "", time: 0 });
  const choices = [...preloadedCommunes, ...savedCommunes];
  const selectedIndex = choices.findIndex((item) => item.code === selectedCode);
  const selectedChoice = choices[selectedIndex];
  const isOpen = open && !disabled;

  function openList(index: number) {
    setActiveIndex(index);
    setOpen(true);
  }

  function choose(index: number) {
    const choice = choices[index];
    if (!choice) throw new Error("Commune sélectionnée introuvable.");
    onSelect(choice.code);
    setOpen(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        if (!isOpen) {
          openList(
            selectedIndex >= 0
              ? selectedIndex
              : step === 1
                ? 0
                : choices.length - 1,
          );
        } else {
          setActiveIndex((index) =>
            Math.max(0, Math.min(choices.length - 1, index + step)),
          );
        }
        break;
      }
      case "Home":
      case "End":
        if (isOpen) {
          event.preventDefault();
          setActiveIndex(event.key === "Home" ? 0 : choices.length - 1);
        }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (isOpen) choose(activeIndex);
        else openList(Math.max(0, selectedIndex));
        break;
      case "Escape":
        if (isOpen) {
          event.preventDefault();
          setOpen(false);
        }
        break;
      default:
        if (
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          const now = Date.now();
          const normalize = (value: string) =>
            value
              .normalize("NFD")
              .replace(/\p{Diacritic}/gu, "")
              .toLowerCase();
          const key = normalize(event.key);
          const text =
            now - search.current.time < 700 ? search.current.text + key : key;
          search.current = { text, time: now };
          const index = choices.findIndex((item) =>
            normalize(item.name).startsWith(text),
          );
          if (index >= 0) {
            event.preventDefault();
            openList(index);
          }
        }
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    document
      .getElementById(`commune-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, isOpen]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  function renderChoices(items: CommuneChoice[], offset: number) {
    return items.map((item, index) => {
      const optionIndex = offset + index;
      return (
        <div
          id={`commune-option-${optionIndex}`}
          className={`commune-option ${activeIndex === optionIndex ? "is-active" : ""}`}
          role="option"
          aria-selected={item.code === selectedCode}
          key={item.code}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(optionIndex)}
        >
          <span>{item.name}</span>
          <span className="commune-option-code">{item.code}</span>
        </div>
      );
    });
  }

  return (
    <div className="commune-selector" onBlur={() => setOpen(false)}>
      <label id="commune-choice-label" htmlFor="commune-choice">
        Communes disponibles
      </label>
      <button
        id="commune-choice"
        className="commune-selector-trigger"
        type="button"
        role="combobox"
        aria-labelledby="commune-choice-label"
        aria-expanded={isOpen}
        aria-controls="commune-options"
        aria-activedescendant={
          isOpen ? `commune-option-${activeIndex}` : undefined
        }
        disabled={disabled}
        onKeyDown={handleKeyDown}
        onClick={() =>
          isOpen ? setOpen(false) : openList(Math.max(0, selectedIndex))
        }
      >
        <span>
          {selectedChoice
            ? `${selectedChoice.name} (${selectedCode})`
            : "Sélectionner une commune"}
        </span>
        <span className="commune-selector-chevron" aria-hidden="true" />
      </button>
      {isOpen && (
        <div
          id="commune-options"
          className="commune-options"
          role="listbox"
          aria-labelledby="commune-choice-label"
        >
          <div
            className="commune-option-group"
            role="group"
            aria-label="Communes préchargées"
          >
            <div className="commune-option-heading" aria-hidden="true">
              Communes préchargées
            </div>
            {renderChoices(preloadedCommunes, 0)}
          </div>
          {savedCommunes.length > 0 && (
            <div
              className="commune-option-group"
              role="group"
              aria-label="Communes ajoutées"
            >
              <div className="commune-option-heading" aria-hidden="true">
                Communes ajoutées
              </div>
              {renderChoices(savedCommunes, preloadedCommunes.length)}
            </div>
          )}
        </div>
      )}
    </div>
  );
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
  const [commune, setCommune] = useState<Commune | null>(null);
  const [selectedCode, setSelectedCode] = useState("");
  const [savedCommunes, setSavedCommunes] = useState<CommuneChoice[]>([]);
  const [tracking, setTracking] = useState<TrackingState>("stopped");
  const [position, setPosition] = useState<Position | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [inside, setInside] = useState<boolean | null>(null);
  const [status, setStatus] = useState("Choisissez une commune.");
  const [error, setError] = useState("");
  const [loadingCommune, setLoadingCommune] = useState(false);
  const [contourOrigin, setContourOrigin] = useState<
    "preloaded" | "saved" | null
  >(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [pwaError, setPwaError] = useState("");
  const watchId = useRef<CallbackID | null>(null);
  const alerting = useRef(false);
  const updateApp = useRef<((reloadPage?: boolean) => Promise<void>) | null>(
    null,
  );

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    updateApp.current = registerSW({
      immediate: true,
      onNeedRefresh: () => setUpdateAvailable(true),
      onRegisterError: () =>
        setPwaError("L’application ne peut pas être préparée hors ligne."),
    });
  }, []);

  useEffect(() => {
    try {
      const saved = listSavedCommunes();
      setSavedCommunes(
        saved.communes.filter(
          (item) =>
            !preloadedCommunes.some((preset) => preset.code === item.code),
        ),
      );
      if (saved.invalidEntries)
        setError("Certaines communes enregistrées sont illisibles.");
    } catch (storageError) {
      setError(
        `Impossible de lire les communes enregistrées : ${describeError(storageError)}`,
      );
    }
  }, []);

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

  function applyCommune(loaded: Commune, origin: "preloaded" | "saved" | null) {
    setCommune(loaded);
    setContourOrigin(origin);
    setPosition(null);
    setAccuracy(null);
    setDistance(null);
    setInside(null);
    alerting.current = false;
    setStatus(
      `Commune chargée : ${loaded.name}${origin === "saved" ? " (contour enregistré, potentiellement ancien)" : ""}`,
    );
  }

  function selectCommune(selected: string) {
    if (!selected) return;
    setError("");
    try {
      const preset = preloadedCommunes.find((item) => item.code === selected);
      const loaded = preset ?? readSavedCommune(selected);
      if (!loaded) throw new Error("Contour enregistré introuvable.");
      applyCommune(loaded, preset ? "preloaded" : "saved");
      setSelectedCode(selected);
    } catch (loadError) {
      setError(
        `Impossible de charger la commune : ${describeError(loadError)}`,
      );
    }
  }

  async function loadCommune(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    if (!INSEE_CODE.test(normalizedCode)) {
      setError("Saisissez un code INSEE de commune à 5 caractères.");
      return;
    }
    if (preloadedCommunes.some((item) => item.code === normalizedCode)) {
      selectCommune(normalizedCode);
      setCode("");
      return;
    }

    setLoadingCommune(true);
    setError("");
    setStatus("Recherche du contour officiel…");
    try {
      const loaded = await fetchCommune(normalizedCode);
      applyCommune(loaded.commune, loaded.fromCache ? "saved" : null);
      if (loaded.storageWarning) {
        setSelectedCode("");
        setError(
          "Contour chargé, mais son enregistrement hors ligne a échoué.",
        );
      } else {
        setSavedCommunes((current) => [
          ...current.filter((item) => item.code !== normalizedCode),
          { code: normalizedCode, name: loaded.commune.name },
        ]);
        setSelectedCode(normalizedCode);
      }
      setCode("");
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
        <p className="hint">
          Le suivi peut s’interrompre en arrière-plan ou écran verrouillé. La
          vibration n’est pas disponible sur tous les navigateurs : ne vous y
          fiez pas comme seul moyen de repérage.
        </p>
      </section>

      {pwaError && (
        <p className="error-message" role="alert">
          {pwaError}
        </p>
      )}
      {updateAvailable && (
        <section className="panel" aria-live="polite">
          <p>
            Une mise à jour est disponible. Arrêtez le suivi avant de
            l’installer.
          </p>
          <button
            className="button button-secondary"
            type="button"
            disabled={tracking !== "stopped"}
            onClick={() => {
              void updateApp
                .current?.(true)
                .catch(() =>
                  setPwaError("Impossible d’installer la mise à jour."),
                );
            }}
          >
            Mettre à jour
          </button>
        </section>
      )}

      <section className="panel commune-panel">
        <div className="section-heading">
          <span className="step">01</span>
          <div>
            <p className="eyebrow">Commune à surveiller</p>
            <h2>{commune?.name ?? "Choisir une commune"}</h2>
          </div>
        </div>
        <CommuneSelector
          selectedCode={selectedCode}
          savedCommunes={savedCommunes}
          disabled={tracking !== "stopped" || loadingCommune}
          onSelect={selectCommune}
        />
        {contourOrigin && (
          <p className="hint" role="status">
            {contourOrigin === "preloaded"
              ? "Contour préchargé dans l’application : il peut être ancien."
              : "Contour enregistré sur cet appareil : il peut être ancien."}
          </p>
        )}
        <form className="add-commune" onSubmit={loadCommune}>
          <label htmlFor="insee-code">Ajouter une commune par code INSEE</label>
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
              {loadingCommune ? "Chargement…" : "Ajouter"}
            </button>
          </div>
          <p className="hint">
            Ajoutez une commune avec son code INSEE et une connexion Internet.
            Son contour sera conservé sur cet appareil.
          </p>
        </form>
      </section>

      <section className="panel tracking-panel" aria-live="polite">
        <div className="section-heading">
          <span className="step">02</span>
          <div>
            <p className="eyebrow">Suivi en direct</p>
            <h2>Carte de situation</h2>
          </div>
        </div>
        {commune && (
          <CommuneMap
            name={commune.name}
            geometry={commune.geometry}
            position={position}
            distance={distance}
            inside={inside}
          />
        )}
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
