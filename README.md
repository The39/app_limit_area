# Alerte de limite communale

Prototype Android en Python qui surveille la position GPS et fait vibrer le
téléphone à moins de 30 m du contour d'une commune française.

## Première version

- Saisir le code INSEE d'une commune pour charger son contour depuis l'API
  officielle [geo.api.gouv.fr](https://geo.api.gouv.fr/).
- Démarrer le suivi GPS lorsque l'application est ouverte.
- Afficher la distance à la limite et vibrer à l'entrée dans la zone des 30 m.
  Une marge de réarmement de 40 m évite les vibrations répétées.

Les limites affichées par Google Maps ne sont pas proposées comme un jeu de
données géographiques directement exploitable par cette application. Ce
prototype utilise donc les contours officiels des communes françaises ; il ne
garantit pas une correspondance exacte avec le rendu Google Maps. La distance
est une estimation locale et la précision réelle dépend du GPS du téléphone.

## Étapes du projet

1. Valider la source des limites et la zone géographique à couvrir.
2. Construire et tester le calcul de distance et le déclenchement de l'alerte.
3. Configurer la compilation Android, les permissions de localisation, Internet
   et vibration, puis tester sur un téléphone réel.
4. Ajouter, si souhaité, une carte et la recherche de commune par nom.
5. Décider si le suivi doit continuer écran éteint ; cela nécessite un service
   Android au premier plan et des permissions supplémentaires.
6. Tester la précision, la consommation de batterie et les cas sans réseau/GPS,
   puis préparer la publication et les informations de confidentialité.

Cette première version ne suit la position que lorsque l'application est
ouverte. La configuration de compilation Android et le suivi en arrière-plan
restent à mettre en place.