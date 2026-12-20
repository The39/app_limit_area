# Limites de commune

Application React + Capacitor pour surveiller la position GPS et vibrer à
l’approche du contour officiel d’une commune française.

## Fonctionnalités

- Choisir Saint-Georges-d'Espéranche, Courvières ou Arbois, dont les contours
  sont intégrés à l’application, ou ajouter une commune par code INSEE à cinq
  caractères, y compris les codes corses.
- Charger le contour communal depuis l’API officielle
  [geo.api.gouv.fr](https://geo.api.gouv.fr/).
- Suivre la position GPS et afficher la distance ainsi que le côté de la
  limite où se trouve l’utilisateur.
- Afficher une flèche orientée selon le cap du téléphone sur la carte, après
  activation de la boussole et autorisation de l’accès aux capteurs si demandée.
- Vibrer une fois à moins de 30 m du contour. L’alerte se réarme à partir de
  40 m afin d’éviter les vibrations répétées.

Les limites affichées par Google Maps ne sont pas proposées comme un jeu de
données géographiques directement exploitable par cette application. Les
contours officiels ne garantissent donc pas une correspondance exacte avec le
rendu Google Maps. La distance est une estimation locale et la précision réelle
dépend du GPS du téléphone.

## Développement web

Installer Node.js 20.19+ ou 22.12+, puis :

```sh
npm ci
npm run dev
```

Le navigateur doit autoriser la géolocalisation. En dehors de `localhost`, le
site doit être servi en HTTPS. Contrôles :

```sh
npm test
npm run lint
npm run format:check
npm run build
```

Pour afficher le cap, appuyer sur « Activer la boussole » depuis la carte et
autoriser l’accès aux capteurs si le téléphone le demande. La flèche indique
le haut du téléphone par rapport au nord ; la disponibilité et la précision
dépendent de l’appareil et de ses capteurs.

## Installation et utilisation hors ligne

Publier le contenu de `dist` sur un serveur HTTPS, puis installer l’application
depuis le menu du navigateur (sur iPhone : Partager, puis « Sur l’écran
d’accueil »). L’interface et ses ressources sont enregistrées après la première
visite. Les contours de Saint-Georges-d'Espéranche (38389), Courvières (25176)
et Arbois (39013), téléchargés depuis geo.api.gouv.fr le 20 décembre 2026,
sont intégrés à l’application. Ajouter les autres communes avec Internet avant
de partir : elles resteront disponibles dans la liste sur cet appareil.
Les contours préchargés ou enregistrés peuvent être anciens. Le stockage du
navigateur peut être effacé ou indisponible ; vérifier l’accès hors ligne avant
de partir.

Après publication d’une nouvelle version, l’application propose une mise à jour
quand elle est disponible. Arrêter le suivi GPS avant de l’appliquer. Le mode
hors ligne et l’installation doivent être testés avec le build de production,
pas avec le serveur de développement Vite.

Le GPS peut fonctionner sans Internet, mais son acquisition et sa précision
varient. Le suivi et les alertes ne sont pas garantis en arrière-plan ou écran
verrouillé. La vibration dépend du navigateur et n’est notamment pas disponible
sur Safari iOS : ne pas se fier à cette alerte comme seul moyen de repérage.

## Android avec Capacitor

Installer Android Studio, un JDK pris en charge par la version d’Android Gradle
Plugin installée, et le SDK Android. Ajouter le projet natif une seule fois :

```sh
npx cap add android
```

Après chaque modification web, synchroniser puis ouvrir le projet Android :

```sh
npm run cap:sync
npm run cap:open
```

Dans Android Studio, sélectionner un appareil ou un émulateur, puis lancer
l’application. Capacitor demande l’autorisation de localisation au démarrage
du suivi ; l’accès Internet sert à charger les contours.

Le suivi actuel est prévu lorsque l’application est ouverte. Un service Android
au premier plan et des permissions supplémentaires seront nécessaires pour
continuer de façon fiable écran verrouillé ou application en arrière-plan.
Tester le GPS et la vibration sur un téléphone réel avant toute utilisation
sur le terrain.

Les fichiers `main.py`, `pyproject.toml` et `buildozer.spec` sont conservés
comme référence de l’ancien prototype Kivy ; ils ne sont plus utilisés par les
commandes React ou Capacitor.
