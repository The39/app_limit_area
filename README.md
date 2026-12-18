# Limites de commune

Application React + Capacitor pour surveiller la position GPS et vibrer à
l’approche du contour officiel d’une commune française.

## Fonctionnalités

- Saisir un code INSEE à cinq caractères, y compris les codes corses.
- Charger le contour communal depuis l’API officielle
  [geo.api.gouv.fr](https://geo.api.gouv.fr/).
- Suivre la position GPS et afficher la distance ainsi que le côté de la
  limite où se trouve l’utilisateur.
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
