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

## Contribuer

Ce dépôt est la source d’Expect Transcription : on y travaille à plusieurs, par branches et demandes de fusion, et chaque demande est vérifiée automatiquement sur Mac et sur Windows. Pour commencer :

```sh
git clone https://github.com/NicolasNaiditch/expect-transcription.git
cd expect-transcription
npm ci
npm run verifier        # les essais automatiques : tout doit passer
```

Puis, selon ce que vous voulez faire :

| Pour… | Lire |
|---|---|
| comprendre où est quoi dans le code | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| proposer une modification (branches, demande de fusion, relecture) | [CONTRIBUTING.md](CONTRIBUTING.md) |
| lancer l’app depuis les sources et construire le paquet Mac | [docs/construire-mac.md](docs/construire-mac.md) |
| construire et essayer sous Windows | [docs/construire-windows.md](docs/construire-windows.md) |
| signaler un défaut ou proposer une idée | les [tickets](../../issues) (modèles « Un défaut » et « Une idée ») |
| une question de sécurité | [SECURITY.md](SECURITY.md) |

Pas besoin de savoir coder pour aider : un essai sur votre ordinateur, avec son modèle et le temps de transcription, est déjà très utile.

## Licence

Le code est publié sous licence MIT ([LICENSE](LICENSE)). Le nom, le logo et les éléments d’identité ExpectPatient (dont `renderer/partage/assets/expectpatient-mark.svg` et les icônes de `build/`) n’entrent pas dans cette licence et ne peuvent pas être réutilisés sans autorisation. Les composants tiers (Electron, whisper.cpp, SDL2, sherpa-onnx, ONNX Runtime, runtime Visual C++ de Microsoft) et les modèles (Whisper, Silero VAD, pyannote, CAM++) gardent leurs licences : [vendor/LICENCES-TIERS.txt](vendor/LICENCES-TIERS.txt).

Conçue par Nicolas Naïditch (ExpectPatient) et développée avec l’assistance de Claude Code, sous sa supervision.
