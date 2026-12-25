# Construire et valider sous Windows

Une version préparée depuis un Mac n’est pas une version Windows validée. Ce qui suit se fait sur un vrai PC Windows 10 ou 11 x64, de préférence un modèle modeste (8 Go de mémoire, sans carte graphique dédiée) puis un modèle à 16 Go. Sous Windows, le moteur calcule avec le processeur seul : la carte graphique ne compte pas.

## Construire

1. Installer Node.js LTS (site officiel), puis se placer à la racine du dépôt.
2. `npm ci`, puis `npm run verifier` : contrôle la base commune (`renderer\partage\partage.json`) et lance tous les essais Node.
3. Télécharger depuis leurs sources officielles, puis préparer le moteur (le script vérifie taille et SHA-256 de chacun) :
   - `whisper-bin-x64.zip`, release whisper.cpp b5454 (SHA-256 `6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb`) ;
   - `VC_redist.x64.exe`, Microsoft 14.51.36247.0 (SHA-256 `843068991daaa1f73ad9f6239bce4d0f6a07a51f18c37ea2a867e9beca71295c`) ;
   - `sherpa-onnx-v2.0.1-win-x64-shared-MT-Release-no-tts.tar.bz2` (SHA-256 `a644dfe2f7944afec9a356d2557c0452380f20ffcf2f8c704653cfce37558596`).

   ```
   node scripts\preparer-moteur.mjs --windows whisper-bin-x64.zip --runtime-windows VC_redist.x64.exe --locuteurs-windows sherpa-onnx-v2.0.1-win-x64-shared-MT-Release-no-tts.tar.bz2
   ```
4. `node node_modules\electron\install.js` (Electron 45 ne télécharge plus son binaire à l’installation), puis `npm run demarrer` pour essayer, ou `npm run paquet:windows` pour l’installateur NSIS dans `dist\`.

Sans signature Authenticode, Windows affiche « Windows a protégé votre ordinateur » ; Smart App Control peut bloquer l’installateur. Noter ce que voit la personne qui installe.

Une fois la version publiée, l’action « Essayer l’installeur Windows » (onglet Actions) l’installe sur une machine neuve, la lance et lui fait transcrire une phrase. Elle ne remplace pas la grille ci-dessous.

## Grille de recette (données fictives ou autorisées)

| Parcours | Attendu | Noter |
|---|---|---|
| Installer par-dessus la version précédente | installation dans le compte, sans droits d’administrateur ni page « Pour qui installer ? » ; icône sur le .exe, le Bureau et le menu Démarrer ; modèles et enregistrements gardés | |
| Premier lancement | conditions à lire une fois, présentation en trois écrans, « Tout installer » télécharge le modèle conseillé (Rapide dès 3,5 Go de mémoire, Léger en dessous) | |
| Première transcription d’un court son fictif | texte obtenu, sans « composant Windows manque » : le moteur utilise les fichiers Microsoft joints dans `resources\bin` | |
| Déposer un fichier à plusieurs voix | « Voix · N repérées » ; « Pas le bon nombre de personnes ? », indiquer le nombre, « Rechercher les voix » : « Recherche faite. N voix trouvées pour N personnes indiquées. » Noter le temps de la recherche | |
| Transcrire 10 min et 60 min avec Rapide | durée, mémoire maximale (Gestionnaire des tâches) ; dans Réglages, « Pour une heure d’enregistrement : environ X min » | |
| Fermer la fenêtre pendant une transcription | notification « la transcription continue », puis « Le texte est prêt » | |
| Enregistrer le son de l’ordinateur + le micro | les deux sons dans le texte ; témoin dans la zone de notification | |
| Micro refusé dans Paramètres › Confidentialité | message qui parle du micro, bouton qui ouvre ce réglage | |
| Débrancher le micro USB pendant un enregistrement | arrêt, son gardé, raison écrite en haut de la page | |
| Déposer un M4A de téléphone, un MP4 de visio, un MP3, un WAV | « Préparation du son » puis texte ; un MP4 nommé `.mp3` est reconnu | |
| Titre avec accents ou caractères non latins | la transcription aboutit | |
| Corriger : clic sur un mot, double-clic, clic ailleurs | l’écoute part du mot ; la correction se valide ; le lecteur reste à l’écran | |
| Exporter en TXT, Word et SRT, complet puis anonymisé | aucun nom ni numéro dans les exports anonymisés | |
| Télécharger un autre modèle, couper le réseau à mi-course, reprendre | reprise sans repartir de zéro, empreinte vérifiée | |
| Mettre à la corbeille puis restaurer | dossier complet restauré | |
| Désinstaller | `Documents\Expect Transcription` conservé | |

Rapporter la configuration (processeur, mémoire, version de Windows) avec chaque mesure, de préférence dans un ticket « Un défaut ». Aucun enregistrement réel sans l’accord des personnes enregistrées.
