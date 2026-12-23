# Affiche — v0.4

Suivi des sorties (albums, singles, EP) de tes artistes, via l'API publique Deezer.
Concerts et festivals autour de Grenoble, collectés chaque nuit par GitHub Actions.

## Installation

1. Dézippe le dossier dans `C:\projets\Affiche`.
2. Double-clique sur **installer.bat** : il installe tout et lance l'appli (scanne le QR code avec Expo Go).

## Compiler l'APK

Double-clique sur **compiler-apk.bat** : il prépare la partie Android si besoin, compile et ouvre le dossier de l'APK
(`C:\projets\Affiche\android\app\build\outputs\apk\release`).

## Mettre en route la collecte des concerts (une seule fois)

1. Crée sur GitHub un dépôt **public** nommé `Affiche` (sinon, change le nom dans `src/config.js`).
2. Envoie le projet dessus (avec le dossier `.github`).
3. Onglet **Actions** du dépôt → **Concerts** → **Run workflow**.
4. Ouvre le passage terminé, étape « Collecter les concerts » : chaque source affiche le nombre de dates trouvées.
5. Ensuite, ça tourne tout seul chaque nuit vers 4 h et met à jour `data/concerts.json`.

Le même passage collecte aussi l'agenda culturel (`data/culture.json`).

Si une source affiche 0 : télécharge « pages-lues » en bas de la page du passage et envoie-moi le fichier .html de cette source.

Ajouter une salle, un festival ou un lieu culturel : modifie `scraper/sources.json` (directement sur GitHub, ça marche).

## Ce que fait l’appli

- **+** : recherche d'un artiste sur Deezer (photo + nombre de fans), touche pour le suivre
- **Sorties** : À venir / Ces 30 derniers jours / Plus ancien, filtres Tout / Albums / Singles / EP,
  badges NOUVEAU (14 jours) et « DANS X J », toucher une sortie l'ouvre dans Deezer
- Mise à jour automatique à l'ouverture si la dernière date de plus de 6 h, ou en tirant la liste vers le bas
- **Artistes** : fiche avec la discographie, « Ne plus suivre » (ou appui long), export / import de sauvegarde
- **Concerts** : onglet Grenoble (festivals proches + concerts de l'agglo) et onglet Lyon · Chambéry · alentours ; toucher ouvre la page
- **Culture** : Expos (en ce moment / bientôt, badges NOUVEAU et DERNIERS JOURS), Spectacles (théâtre, danse, humour, MC2 : cette semaine / dans le mois / plus tard) et fiche des Musées
- Sur la fiche d'un artiste : « Autres façons d'écrire son nom » si une date passe à travers
- Ta liste d'artistes reste sur le téléphone : pas de compte
