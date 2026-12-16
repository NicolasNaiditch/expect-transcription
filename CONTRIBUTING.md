# Contribuer à Expect Transcription

Merci de prendre le temps. Toute remarque compte : ce qui manque, ce qui gêne, ce qui ne marche pas sur votre ordinateur.

## Une suggestion ou un défaut

- Ouvrez une *issue*, ou écrivez à **nicolas.naiditch@expectpatient.com**.
- Pour un défaut, dites ce que vous faisiez, ce qui s’est affiché, votre système (Mac ou Windows, version) et la version de l’app (page « Mentions légales »).
- **N’envoyez jamais d’enregistrement ni de transcription de personnes réelles** sans leur accord. Un son fictif, ou une description, suffit presque toujours.

## Proposer une modification

1. Gardez le périmètre : une app locale, sans compte ni envoi. Une fonction qui ferait sortir du son ou du texte de l’ordinateur n’entrera pas.
2. Pas de nouvelle dépendance sans en dire la raison, la licence et la taille.
3. Les essais passent avant la demande de fusion :
   `npm run verifier`, puis la recette navigateur (`tests/recette/`, voir [docs/construire-mac.md](docs/construire-mac.md)) si l’interface change.
4. L’interface reste en français, utilisable au clavier, en thème sombre et avec le mouvement réduit ; les cibles font au moins 44 px.
5. Le texte affiché dit ce qui se passe réellement (enregistré, envoyé, supprimé) : jamais une promesse que le code ne tient pas.

## Travailler à plusieurs sur ce dépôt

Ce dépôt fait foi : il n’y a pas d’autre copie du code à tenir à jour. Pour vous repérer dans le code, commencez par [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

1. **Un sujet, une branche.** Partez de `main` à jour, nommez la branche d’après le sujet (`correction/export-word`, `idee/surligner-passages`), et liez le ticket s’il existe.
2. **Une demande de fusion par sujet**, petite de préférence. Dites ce qui change pour la personne qui utilise l’app, sur Mac, sur Windows ou les deux, et comment vous l’avez vérifié.
3. **La vérification automatique** (`npm run verifier`, sur Mac et sur Windows) doit être verte avant la fusion. Elle ne lance pas le vrai moteur ni l’app : un changement de capture, de son ou d’installation s’essaie aussi à la main, sur l’ordinateur concerné.
4. **Relecture.** Nicolas Naïditch relit et fusionne. On ne pousse pas directement sur `main`.
5. **Versions et paquets.** Le numéro de version (`package.json`) et les paquets publiés dans les versions sont l’affaire de la personne qui publie, après un essai sur Mac et sur PC.

Deux dossiers ne se modifient pas ici :
- `renderer/partage/` (et `main/attribution.json`, `tests/fixtures/speaker-attribution.json`) : base commune avec l’app de réunion d’ExpectPatient, contrôlée par empreintes (`partage.json`) ; une modification casse `npm run verifier`. Ouvrez un ticket.
- `renderer/anonymisation/lexiques.js` : généré par `scripts/importer_lexiques.py`.

Les tickets ont deux modèles, « Un défaut » et « Une idée » : ils demandent l’ordinateur (système, mémoire, processeur), la version de l’app et le modèle utilisé, sans lesquels un défaut de transcription ne se reproduit pas.

## L’anonymisation

Elle est volontairement large et sans relecture. Un faux positif (un mot masqué de trop) est préférable à un nom laissé. Toute modification vient avec des phrases d’essai fictives dans `tests/anonymisation.test.mjs` : ce qui doit partir, ce qui doit rester. Les lexiques de `renderer/anonymisation/lexiques.js` sont générés : ne pas les éditer à la main.
