"""Android prototype: vibrate when approaching a French commune boundary."""

from __future__ import annotations

import json
import math
import threading
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from kivy.app import App
from kivy.clock import Clock
from kivy.metrics import dp
from kivy.uix.boxlayout import BoxLayout
from kivy.uix.button import Button
from kivy.uix.label import Label
from kivy.uix.textinput import TextInput
from plyer import gps, vibrator

EARTH_RADIUS_METERS = 6_371_000
ALERT_DISTANCE_METERS = 30
ALERT_RESET_DISTANCE_METERS = 40
COMMUNE_API_URL = "https://geo.api.gouv.fr/communes"
BOUNDARY_EPSILON = 1e-9


def _point_on_segment(
    longitude: float,
    latitude: float,
    start: list[float] | tuple[float, float],
    end: list[float] | tuple[float, float],
) -> bool:
    x1, y1 = start[:2]
    x2, y2 = end[:2]
    delta_x = x2 - x1
    delta_y = y2 - y1
    length_squared = delta_x * delta_x + delta_y * delta_y

    if length_squared == 0:
        return math.hypot(longitude - x1, latitude - y1) <= BOUNDARY_EPSILON

    projection = ((longitude - x1) * delta_x + (latitude - y1) * delta_y) / length_squared
    clamped_projection = max(0.0, min(1.0, projection))
    closest_longitude = x1 + clamped_projection * delta_x
    closest_latitude = y1 + clamped_projection * delta_y
    return math.hypot(longitude - closest_longitude, latitude - closest_latitude) <= BOUNDARY_EPSILON


def _point_in_ring(longitude: float, latitude: float, ring: list[list[float]]) -> bool:
    inside = False
    previous = ring[-1]
    for current in ring:
        if _point_on_segment(longitude, latitude, previous, current):
            return True
        x1, y1 = previous[:2]
        x2, y2 = current[:2]
        if (y1 > latitude) != (y2 > latitude):
            crossing_longitude = (x2 - x1) * (latitude - y1) / (y2 - y1) + x1
            if longitude < crossing_longitude:
                inside = not inside
        previous = current
    return inside


def _point_in_polygon(longitude: float, latitude: float, rings: list[list[list[float]]]) -> bool:
    if not rings or not _point_in_ring(longitude, latitude, rings[0]):
        return False
    return not any(
        _point_in_ring(longitude, latitude, hole) for hole in rings[1:]
    )


def distance_to_boundary_meters(
    longitude: float, latitude: float, geometry: dict
) -> tuple[float, bool]:
    """Return the distance to the nearest ring and whether the point is in the commune."""
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")
    if geometry_type == "Polygon":
        polygons = [coordinates]
    elif geometry_type == "MultiPolygon":
        polygons = coordinates
    else:
        raise ValueError(f"Géométrie de commune non prise en charge : {geometry_type}")

    nearest_distance = math.inf
    inside = False
    longitude_scale = (
        EARTH_RADIUS_METERS * math.cos(math.radians(latitude)) * math.pi / 180
    )
    latitude_scale = EARTH_RADIUS_METERS * math.pi / 180

    for rings in polygons:
        if _point_in_polygon(longitude, latitude, rings):
            inside = True
        for ring in rings:
            for start, end in zip(ring, ring[1:]):
                start_x = (start[0] - longitude) * longitude_scale
                start_y = (start[1] - latitude) * latitude_scale
                end_x = (end[0] - longitude) * longitude_scale
                end_y = (end[1] - latitude) * latitude_scale
                segment_x = end_x - start_x
                segment_y = end_y - start_y
                segment_length_squared = segment_x**2 + segment_y**2
                if segment_length_squared == 0:
                    distance = math.hypot(start_x, start_y)
                else:
                    fraction = max(
                        0.0,
                        min(
                            1.0,
                            -(
                                start_x * segment_x + start_y * segment_y
                            )
                            / segment_length_squared,
                        ),
                    )
                    closest_x = start_x + fraction * segment_x
                    closest_y = start_y + fraction * segment_y
                    distance = math.hypot(closest_x, closest_y)
                nearest_distance = min(nearest_distance, distance)

    if math.isinf(nearest_distance):
        raise ValueError("Le contour de la commune ne contient aucun segment.")
    return nearest_distance, inside


class BoundaryAlertApp(App):
    def build(self) -> BoxLayout:
        self.title = "Limites de commune"
        self.geometry: dict | None = None
        self.commune_name = ""
        self.is_tracking = False
        self.is_alerting = False

        layout = BoxLayout(
            orientation="vertical",
            padding=dp(20),
            spacing=dp(12),
        )
        layout.add_widget(
            Label(
                text="Alerte de limite communale",
                font_size="22sp",
                size_hint_y=None,
                height=dp(48),
            )
        )
        layout.add_widget(
            Label(
                text="Entrez le code INSEE de la commune à surveiller.",
                size_hint_y=None,
                height=dp(36),
            )
        )
        self.code_input = TextInput(
            hint_text="Ex. 75056",
            multiline=False,
            input_filter=self._filter_code,
            size_hint_y=None,
            height=dp(48),
        )
        layout.add_widget(self.code_input)

        self.load_button = Button(
            text="Charger la commune",
            size_hint_y=None,
            height=dp(48),
        )
        self.load_button.bind(on_release=self.load_commune)
        layout.add_widget(self.load_button)

        self.track_button = Button(
            text="Démarrer le suivi GPS",
            disabled=True,
            size_hint_y=None,
            height=dp(48),
        )
        self.track_button.bind(on_release=self.toggle_tracking)
        layout.add_widget(self.track_button)

        self.distance_label = Label(text="Distance à la limite : --")
        layout.add_widget(self.distance_label)
        self.status_label = Label(text="Chargez une commune pour commencer.")
        layout.add_widget(self.status_label)
        return layout

    @staticmethod
    def _filter_code(value: str, _from_undo: bool) -> str:
        return "".join(character for character in value if character.isalnum())[:5]

    def load_commune(self, *_args: object) -> None:
        code = self.code_input.text.strip().upper()
        if len(code) not in (5,):
            self.status_label.text = "Saisissez un code INSEE de commune à 5 caractères."
            return

        self.load_button.disabled = True
        self.status_label.text = "Recherche du contour officiel…"
        threading.Thread(
            target=self._fetch_commune,
            args=(code,),
            daemon=True,
        ).start()

    def _fetch_commune(self, code: str) -> None:
        query = urlencode(
            {
                "code": code,
                "fields": "nom,code",
                "format": "geojson",
                "geometry": "contour",
            }
        )
        try:
            with urlopen(f"{COMMUNE_API_URL}?{query}", timeout=15) as response:
                result = json.loads(response.read().decode("utf-8"))
            features = result.get("features", [])
            if not features or not features[0].get("geometry"):
                raise ValueError("Commune introuvable ou contour indisponible.")
            feature = features[0]
            name = feature.get("properties", {}).get("nom", code)
            geometry = feature["geometry"]
            Clock.schedule_once(
                lambda _dt: self._commune_loaded(name, geometry), 0
            )
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, ValueError) as error:
            Clock.schedule_once(
                lambda _dt, message=str(error): self._commune_failed(message), 0
            )

    def _commune_loaded(self, name: str, geometry: dict) -> None:
        self.geometry = geometry
        self.commune_name = name
        self.load_button.disabled = False
        self.track_button.disabled = False
        self.status_label.text = f"Commune chargée : {name}"

    def _commune_failed(self, message: str) -> None:
        self.load_button.disabled = False
        self.status_label.text = f"Impossible de charger la commune : {message}"

    def toggle_tracking(self, *_args: object) -> None:
        if self.is_tracking:
            gps.stop()
            self.is_tracking = False
            self.is_alerting = False
            self.track_button.text = "Démarrer le suivi GPS"
            self.status_label.text = "Suivi GPS arrêté."
            return

        if self.geometry is None:
            self.status_label.text = "Chargez d’abord une commune."
            return

        try:
            from kivy.utils import platform

            if platform == "android":
                from android.permissions import Permission, request_permissions

                request_permissions(
                    [
                        Permission.ACCESS_COARSE_LOCATION,
                        Permission.ACCESS_FINE_LOCATION,
                    ],
                    self._on_permissions,
                )
            else:
                self._start_gps()
        except (ImportError, NotImplementedError, RuntimeError) as error:
            self.status_label.text = f"Impossible de démarrer le GPS : {error}"

    def _on_permissions(self, _permissions: list[str], grants: list[bool]) -> None:
        if grants and all(grants):
            Clock.schedule_once(lambda _dt: self._start_gps(), 0)
        else:
            self.status_label.text = "L’autorisation de localisation est nécessaire."

    def _start_gps(self) -> None:
        try:
            gps.configure(
                on_location=self._on_location,
                on_status=self._on_gps_status,
            )
            gps.start(minTime=5000, minDistance=2)
            self.is_tracking = True
            self.is_alerting = False
            self.track_button.text = "Arrêter le suivi GPS"
            self.status_label.text = "Recherche de la position GPS…"
        except (NotImplementedError, RuntimeError, PermissionError) as error:
            self.status_label.text = f"Impossible de démarrer le GPS : {error}"

    def _on_gps_status(self, status: str, message: str) -> None:
        Clock.schedule_once(
            lambda _dt: setattr(self.status_label, "text", f"{status} : {message}"),
            0,
        )

    def _on_location(self, **location: str) -> None:
        try:
            latitude = float(location["lat"])
            longitude = float(location["lon"])
        except (KeyError, TypeError, ValueError):
            Clock.schedule_once(
                lambda _dt: setattr(
                    self.status_label, "text", "La position GPS reçue est invalide."
                ),
                0,
            )
            return
        Clock.schedule_once(
            lambda _dt: self._update_distance(latitude, longitude), 0
        )

    def _update_distance(self, latitude: float, longitude: float) -> None:
        if self.geometry is None:
            return
        try:
            distance, inside = distance_to_boundary_meters(
                longitude, latitude, self.geometry
            )
        except ValueError as error:
            self.status_label.text = f"Erreur de calcul : {error}"
            return

        side = "dans la commune" if inside else "hors de la commune"
        self.distance_label.text = f"Limite à {distance:.0f} m ({side})"
        self.status_label.text = f"Surveillance de {self.commune_name}"
        if distance <= ALERT_DISTANCE_METERS and not self.is_alerting:
            try:
                vibrator.vibrate(time=1)
            except (NotImplementedError, RuntimeError) as error:
                self.status_label.text = f"Vibration indisponible : {error}"
            self.is_alerting = True
        elif distance >= ALERT_RESET_DISTANCE_METERS:
            self.is_alerting = False

    def on_stop(self) -> None:
        if self.is_tracking:
            gps.stop()
            self.is_tracking = False


if __name__ == "__main__":
    BoundaryAlertApp().run()
