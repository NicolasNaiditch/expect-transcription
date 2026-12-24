# Où est quoi

Une page pour s'y retrouver avant de toucher au code. Expect Transcription est une app [Electron](https://www.electronjs.org/) : du JavaScript sans compilation ni framework, découpé en trois couches, plus deux moteurs lancés à part.

```mermaid
flowchart LR
  R["renderer/<br>interface isolée<br>(Chromium)"] -- "pont nommé<br>preload.js" --> M["main/<br>processus principal<br>(Node)"]
  M -- "processus séparé" --> W["whisper.cpp<br>le texte"]
  M -- "processus séparé" --> S["sherpa-onnx<br>les voix"]
  M --> D[("Documents/<br>Expect Transcription")]
```

- **`renderer/`** : tout ce qui s'affiche. Isolé : pas d'accès aux fichiers, pas de Node. Il ne parle au reste que par les fonctions nommées de `preload.js`.
- **`main/`** : le processus principal. Bibliothèque sur le disque, modèles, file de transcription, lancement des moteurs.
- **Les moteurs** (`whisper-cli`, `sherpa-onnx-offline-speaker-diarization`) ne sont pas dans le dépôt : on les prépare dans `vendor/<mac|win>/bin/` (voir [construire sur Mac](construire-mac.md) ou [sur Windows](construire-windows.md)).

## Le trajet d'un son, jusqu'au texte

1. **Il entre.** Par le studio (`renderer/studio.js`, `media.js`, `pcm-worklet.js`), qui envoie le son par paquets à `main/recorder.js` ; ou par un dépôt (`renderer/vues/fichier.js`), dont `renderer/conversion.js` tire un WAV 16 kHz. Le moteur ne lit jamais le fichier déposé lui-même.
2. **Il est rangé.** `main/library.js` crée un dossier par enregistrement dans `Documents/Expect Transcription`.
3. **Il attend son tour.** `main/transcription-queue.js` : un seul moteur à la fois.
4. **Il est transcrit.** `main/transcription-pipeline.js` découpe la parole (`speech-windows.js`), lance whisper.cpp (`transcriber.js`), recale les horaires des mots (`word-timing.js`).
5. **Les voix sont repérées.** `main/diarizer.js` lance sherpa-onnx, puis rend chaque phrase à une voix. Quand la personne indique un nombre, il refait la recherche jusqu'à le trouver.
6. **On le relit.** `renderer/vues/enregistrement.js` affiche le texte par tours de parole ; `vues/correction.js` corrige un passage ; `main/text-edits.js` et `main/speaker-edits.js` gardent les décisions humaines à part de ce que le moteur a proposé, pour qu'elles s'annulent.
7. **Il sort.** `renderer/vues/actions.js` exporte en TXT, Word (`renderer/word.js`) ou SRT, complet ou anonymisé (`renderer/anonymisation/`).

## Les fichiers

**`main/`**

| Fichier | Rôle |
|---|---|
| `main.js` | démarrage, fenêtre, sécurité, toutes les réponses au pont (`ipcMain`) |
| `library.js` | la bibliothèque : dossiers, infos, transcriptions, versions, corbeille |
| `recorder.js` | écriture de l'enregistrement au fil de l'eau (WebM, WAV 16 kHz, pistes) |
| `models.js` | catalogue (`modeles.json`), conseil selon l'ordinateur, téléchargement vérifié |
| `transcription-queue.js` | la file : un moteur à la fois, reprise après un arrêt brutal |
| `transcription-pipeline.js` | l'enchaînement d'une transcription, source par source |
| `transcriber.js`, `speech-windows.js`, `word-timing.js` | whisper.cpp, découpage de la parole, horaires des mots |
| `diarizer.js` | les voix (sherpa-onnx) et leur attribution phrase par phrase |
| `speaker-edits.js`, `text-edits.js` | corrections humaines des voix et du texte, annulables |
| `capture.js`, `indicator.js` | son de l'ordinateur, témoin d'enregistrement hors de la fenêtre |
| `source-archive.js` | compression du son de travail une fois le texte obtenu |
| `attribution.json` | réglages du rattachement des mots aux voix (base commune, voir plus bas) |

**`renderer/`**

| Fichier | Rôle |
|---|---|
| `index.html`, `app.js`, `etat.js`, `ui.js`, `app.css` | coquille, routeur, état partagé, petits outils, styles |
| `vues/` | une page par fichier : `fichier.js` (déposer), `liste.js` (mes enregistrements), `enregistrement.js` (un enregistrement), `correction.js`, `actions.js` (menu et exports), `modeles.js` (réglages) |
| `studio.js`, `media.js`, `pcm-worklet.js`, `ruban.js` | enregistrer : sources, mélange, niveaux |
| `conversion.js`, `opus-ogg.js` | préparer le son d'un fichier déposé |
| `locuteurs.js`, `word.js` | noms des voix, export Word |
| `recherche.js` | chercher dans le texte d'un enregistrement : sans casse ni accents, tours sans résultat repliés, occurrences surlignées (API CSS Custom Highlight, le texte n'est pas réécrit) et comptées |
| `installation.js`, `presentation.js`, `pages.js` | ce qui manque, première ouverture, pages d'information |
| `anonymisation/` | l'anonymisation ; `lexiques.js` est généré par `scripts/importer_lexiques.py` |
| `partage/` | base commune avec l'app de réunion d'ExpectPatient : ne pas modifier ici |

**Le reste**

| Dossier | Rôle |
|---|---|
| `build/` | icônes, autorisations Mac, réglages de l'installeur Windows |
| `native/` | `AudioOutput.swift`, petit outil Mac facultatif (type de sortie audio) |
| `scripts/` | préparer et contrôler le moteur, copier la base commune, signer sur Mac |
| `tests/` | essais automatiques (`*.test.*`, lancés par `npm run verifier`) ; `tests/recette/` : outils de vérification lancés à la main |
| `vendor/` | moteurs préparés (hors git) et leurs licences |
| `.github/` | vérification automatique sur Mac et Windows, modèles de tickets |

## Sur le disque de la personne

Un dossier par enregistrement dans `Documents/Expect Transcription`, lisible sans l'app : `infos.json`, le son (`enregistrement.webm`, ou le fichier déposé), `transcription.json` (la proposition du moteur), `transcription.txt`, et les corrections à part (`corrections-texte.json`, `transcription-versions.json`). Les modèles sont dans le dossier de données de l'app, pas dans Documents.

## Où toucher pour…

- **un texte ou un bouton** : la vue concernée dans `renderer/vues/`, ou `pages.js` pour les pages d'information ;
- **l'apparence** : `renderer/app.css` (les jetons de couleur viennent de `partage/`, qu'on ne modifie pas ici) ;
- **les voix** : `main/diarizer.js`, essais dans `tests/locuteurs.test.cjs` et `tests/nombre-de-voix.test.cjs` ;
- **la qualité du texte** : `main/transcriber.js` et `main/transcription-pipeline.js` ;
- **un export** : `renderer/vues/actions.js`, `renderer/word.js` ;
- **l'anonymisation** : `renderer/anonymisation/anonymiser.js` cherche sur le fil entier de la transcription (motifs, puis noms, puis reprise), avec `noms.js` (prénoms et noms courants) et `sante.js` (médicaments, maladies et services qui restent lisibles) ; phrases d'essai dans `tests/anonymisation.test.mjs`, bancs de parole inventée et angles morts déclarés dans `tests/anonymisation-parole.test.mjs`.

Chaque changement de comportement vient avec un essai qui échoue avant et passe après.
