# Expect Transcription

**Version en cours : 0.3.6, en essai.** Les paquets seront publiés dans les [versions](../../releases) après cet essai : le fichier `.dmg` pour Mac, le `.exe` pour Windows (pas « Source code »).

**English.** Free, offline speech-to-text for Mac (Apple Silicon) and Windows. Record your computer's sound and your microphone, or drop an audio or video file, and get the text on your own computer with [whisper.cpp](https://github.com/ggml-org/whisper.cpp). No account, nothing uploaded. Includes a strict automatic anonymization before pasting a transcript into an online assistant. The interface is in French.

---

Expect Transcription enregistre le son d’un cours, d’une réunion ou d’une visio, ou prend un fichier audio ou vidéo, puis en écrit le texte **sur votre ordinateur**. Pas de compte, rien n’est envoyé par l’app : seuls les modèles se téléchargent, une fois, quand vous le demandez. L’application est offerte par [ExpectPatient](https://www.expectpatient.com/), qui conduit des études en santé.

## Ce que fait l’app

- **Enregistrer** le son de l’ordinateur et le micro. Pause, reprise, témoin dans la barre des menus ou la zone de notification ; fermer la fenêtre ne coupe pas l’enregistrement.
- **Déposer un fichier** : MP3, M4A, WAV, MP4, MOV, WEBM, OGG, OPUS, FLAC, AAC. Un fichier dont l’extension ne correspond pas au contenu (un MP4 nommé `.mp3`) est reconnu. L’original ne bouge pas.
- **Transcrire** dès la fin de l’enregistrement ou du dépôt, avec whisper.cpp. Trois modèles, présélectionnés selon l’ordinateur : « Léger » (60 Mo, moins de 3,5 Go de mémoire), « Rapide » (190 Mo), « Précis » (574 Mo, Mac à puce Apple seulement). Environ 35 Mo de compléments s’y ajoutent (détection de la parole, repérage des voix). Chaque fichier est vérifié par son empreinte ; un téléchargement coupé reprend.
- **Distinguer les locuteurs** avec sherpa-onnx, dans un enregistrement comme dans un fichier déposé. Le nombre de personnes est trouvé seul ; s’il est faux, on l’indique et seules les voix sont refaites. On nomme les voix, et leurs noms suivent dans le texte et les exports. À relire : la machine se trompe, surtout quand deux personnes parlent en même temps ou que les voix se ressemblent.
- **Corriger en réécoutant** : un clic sur un mot lance l’écoute depuis cet endroit, un double-clic ouvre la correction.
- **Exporter** en texte, en Word ou en sous-titres (SRT), en version complète ou anonymisée.
- **Anonymiser** : les noms, lieux, courriels, téléphones, numéros et adresses sont remplacés par des repères (« [PERSONNE 1] »). Réglage large, sans relecture : à relire avant de confier le texte à un service en ligne.

Tout est rangé dans `Documents/Expect Transcription`, un dossier par enregistrement, lisible sans l’app. Si votre dossier Documents est sauvegardé par OneDrive ou iCloud, vos enregistrements le sont aussi.

## Avant d’enregistrer quelqu’un

Prévenez les personnes. Enregistrer sans leur accord les paroles d’une personne prononcées à titre privé ou confidentiel est puni par la loi (en France, article 226-1 du Code pénal) ; un cours appartient aussi à celle ou celui qui le donne. L’app le rappelle à chaque enregistrement ; les mentions légales complètes sont dans l’app.

## Installer

Dans les [versions publiées](../../releases/latest), prenez le `.dmg` (Mac à puce Apple, macOS 14.2 ou plus récent ; pas de version pour Mac Intel) ou le `.exe` (Windows 10 et 11, 64 bits). Les paquets ne sont pas signés par un éditeur reconnu : macOS et Windows affichent un avertissement au premier lancement.

- **Mac** : glissez l’app dans Applications, puis éjectez le disque. Ouvrez-la ; macOS dit ne pas pouvoir la vérifier : cliquez sur Terminé (pas sur « Placer dans la corbeille »). Dans Réglages Système → Confidentialité et sécurité, cliquez sur **Ouvrir quand même** ; macOS demande le mot de passe d’un compte administrateur, puis de confirmer une dernière fois.
- **Windows** : à « Windows a protégé votre ordinateur », cliquez sur **Informations complémentaires**, puis **Exécuter quand même**. L’installation se fait dans votre compte, sans droits d’administrateur.

L’app ne cherche jamais seule une nouvelle version : « Offert par ExpectPatient » donne le numéro installé et un lien vers cette page. Une question, un défaut : nicolas.naiditch@expectpatient.com ou les [tickets](../../issues).

## Construire depuis les sources

Prérequis : Node.js LTS. Les binaires du moteur ne sont pas versionnés : on les prépare depuis leurs sources officielles, contrôlées par SHA-256.

```sh
npm ci
node node_modules/electron/install.js          # Electron 45 ne télécharge plus son binaire à l’installation
npm run verifier                                # tous les essais Node
```

**Mac** : compiler whisper.cpp v1.9.5 avec Metal (`whisper-cli` et le détecteur de parole `whisper-vad-speech-segments`, tous deux obligatoires), puis les placer. Le script de préparation s’arrête en erreur s’il manque un binaire requis.

```sh
scripts/compiler-whisper-mac.sh whisper.cpp-1.9.5.tar.gz [cmake] [dossier de sortie]
node scripts/preparer-moteur.mjs --mac .build/moteur/bin --vad-mac .build/moteur/bin \
  --locuteurs-mac sherpa-onnx-v2.0.1-osx-arm64-shared-no-tts.tar.bz2
npm run demarrer                                # ou : npm run paquet:mac-local (DMG signé ad hoc)
```

Facultatif sur Mac : `node scripts/build-audio-output.mjs` compile `native/AudioOutput.swift`, qui lit seulement le type de la sortie audio active (casque ou haut-parleurs, aucun son) ; sans lui, l’app fonctionne sans cette information.

**Windows** : le binaire officiel `whisper-bin-x64.zip` (release b5454) et le paquet Microsoft `VC_redist.x64.exe` 14.51.36247.0 ; le script vérifie les deux, extrait les quatre DLL du runtime Visual C++ et refuse un moteur dont une dépendance manquerait. Détail et grille d’essai : [WINDOWS.md](WINDOWS.md).

```sh
node scripts/preparer-moteur.mjs --windows whisper-bin-x64.zip --runtime-windows VC_redist.x64.exe \
  --locuteurs-windows sherpa-onnx-v2.0.1-win-x64-shared-MT-Release-no-tts.tar.bz2
npm run paquet:windows
```

## Essais

- `npm run verifier` : processus principal (bibliothèque, liens refusés, écriture, téléchargement et empreintes, import, recherche), sortie du moteur, préparation des fichiers déposés (en-têtes piégés) et anonymisation.
- `node tests/recette-navigateur.mjs --audio <WAV> --webm <WEBM de 30 s>` : parcours complets dans Chromium avec une API simulée, à 390 et 1 280 px, en clair et en sombre. Demande `playwright-core` (`npm i -D playwright-core`, ou `PLAYWRIGHT_CORE=<chemin de son index.mjs>`).
- `node tests/essai-electron.mjs --donnees <dossier neuf> --audio <WAV> --modeles <dossier des modèles> --out <dossier>` : le vrai Electron sur des données fictives isolées (Mac, avec ffmpeg et afconvert).

Aucun essai ne remplace une capture réelle : les autorisations du système et le son d’un vrai bureau se vérifient à la main.

## Organisation

| Dossier | Rôle |
|---|---|
| `main/` | processus principal : bibliothèque, écriture continue, modèles, transcription (whisper-cli en processus séparé), capture, témoin |
| `preload.js` | pont nommé et minimal entre l’interface et l’ordinateur |
| `renderer/` | interface ; `vues/` une vue par fichier, `anonymisation/` l’anonymisation, `conversion.js` la préparation du son des fichiers déposés, `pages.js` les textes d’information |
| `renderer/partage/` | fondation graphique et jetons partagés avec l’app de réunion d’ExpectPatient (copie empreintée) |
| `modeles.json` | catalogue figé des modèles : adresse au commit, taille, SHA-256 |
| `scripts/` | préparation et contrôle du moteur, copie des lexiques d’anonymisation |
| `tests/` | essais Node, recette navigateur, essai Electron |

## Contribuer

Ce dépôt est la source d’Expect Transcription : on y travaille à plusieurs, par branches et demandes de fusion, et chaque demande est vérifiée automatiquement sur Mac et sur Windows. La marche à suivre est dans [CONTRIBUTING.md](CONTRIBUTING.md). Suggestions et défauts : les [tickets](../../issues), ou un courriel à nicolas.naiditch@expectpatient.com. Questions de sécurité : [SECURITY.md](SECURITY.md).

## Licence

Le code est publié sous licence MIT ([LICENSE](LICENSE)). Le nom, le logo et les éléments d’identité ExpectPatient (dont `renderer/partage/assets/expectpatient-mark.svg` et les icônes de `build/`) n’entrent pas dans cette licence et ne peuvent pas être réutilisés sans autorisation. Les composants tiers (Electron, whisper.cpp, SDL2, sherpa-onnx, ONNX Runtime, runtime Visual C++ de Microsoft) et les modèles (Whisper, Silero VAD, pyannote, CAM++) gardent leurs licences : [vendor/LICENCES-TIERS.txt](vendor/LICENCES-TIERS.txt).

Conçue par Nicolas Naïditch (ExpectPatient) et développée avec l’assistance de Claude Code, sous sa supervision.
