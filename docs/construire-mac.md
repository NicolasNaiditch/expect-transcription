# Construire et essayer sur Mac

Pour un Mac à puce Apple (M1 ou plus récent), macOS 14.2 ou plus récent. Il faut Node.js LTS et les outils en ligne de commande de Xcode (`xcode-select --install`), plus CMake pour compiler whisper.cpp.

## 1. Les dépendances et les essais

```sh
npm ci
node node_modules/electron/install.js   # Electron 45 ne télécharge plus son binaire à l’installation
npm run verifier                         # tous les essais automatiques
```

## 2. Le moteur

Les binaires ne sont pas dans le dépôt : on les prépare depuis leurs sources officielles, contrôlées par SHA-256, dans `vendor/mac/bin/` (hors git). Compiler whisper.cpp v1.9.5 avec Metal : `whisper-cli` et le détecteur de parole `whisper-vad-speech-segments` sont tous deux obligatoires. Le script de préparation s’arrête en erreur s’il manque un binaire requis (`scripts/binaires-requis.mjs`).

```sh
scripts/compiler-whisper-mac.sh whisper.cpp-1.9.5.tar.gz [cmake] [dossier de sortie]
node scripts/preparer-moteur.mjs --mac .build/moteur/bin --vad-mac .build/moteur/bin \
  --locuteurs-mac sherpa-onnx-v2.0.1-osx-arm64-shared-no-tts.tar.bz2
```

Facultatif : `node scripts/build-audio-output.mjs` compile `native/AudioOutput.swift`, qui lit seulement le type de la sortie audio active (casque ou haut-parleurs, aucun son) ; sans lui, l’app fonctionne sans cette information.

## 3. Lancer, puis construire le paquet

```sh
npm run demarrer            # l'app depuis les sources
npm run paquet:mac-local    # DMG signé ad hoc dans dist/
```

Un DMG signé ad hoc s’ouvre par « Ouvrir quand même » (Réglages Système › Confidentialité et sécurité). `scripts/signer-mac-certificat.mjs` resigne l’app avec un certificat du Trousseau, pour que macOS garde les autorisations (micro, son du système) d’une version à l’autre sur le Mac qui le détient. Une diffusion signée demandera un Developer ID et la notarisation.

## 4. Les vérifications à la main

Dans `tests/recette/`, des outils qu’on lance soi-même, avec des sons fictifs :

- `node tests/recette/recette-navigateur.mjs --audio <WAV> --webm <WEBM de 30 s>` : parcours complets dans Chromium avec une API simulée (`mock-api.js`), à 390 et 1 280 px, en clair et en sombre. Demande `playwright-core` (`npm i -D playwright-core`, ou `PLAYWRIGHT_CORE=<chemin de son index.mjs>`). Résultats dans `.build/recette-navigateur/`.
- `node tests/recette/essai-electron.mjs --donnees <dossier neuf> --audio <WAV> --modeles <dossier des modèles> --out <dossier>` : le vrai Electron sur des données fictives isolées (avec ffmpeg et afconvert).

Aucun essai ne remplace une capture réelle : les autorisations du système et le son d’un vrai bureau se vérifient à la main. Jamais d’enregistrement de personnes réelles dans le dépôt.
