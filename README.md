<div align="center">

<img src="build/icon.png" width="88" alt="">

# Expect Transcription

**Le texte de vos entretiens, cours et réunions, écrit sur votre ordinateur.**<br>
Gratuit, sans compte. L’enregistrement ne part nulle part.

[**Télécharger pour Mac ou Windows**](../../releases/latest) · [Installer](#installer) · [Signaler un défaut](../../issues/new/choose)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/captures/texte-sombre.webp">
  <img src="docs/captures/texte-clair.webp" alt="Un cours transcrit dans l’app : deux voix repérées, chacune avec son horaire, et le lecteur en bas de l’écran.">
</picture>

<sub>Cours inventé.</sub>

## Ce que fait l’app

- **Transcrire** un fichier audio ou vidéo que vous déposez, ou le son de l’ordinateur et du micro qu’elle enregistre (une visio, un cours en ligne).
- **Distinguer les voix**, que vous nommez ensuite. Si le nombre de personnes est faux, vous l’indiquez et seules les voix sont refaites.
- **Corriger en réécoutant.** Un clic sur un mot lance l’écoute à cet endroit, un double-clic ouvre la correction.
- **Anonymiser.** Les noms, lieux, courriels, téléphones et adresses deviennent des repères, comme « [PERSONNE 1] ».
- **Exporter** en Word, en texte ou en sous-titres (SRT), en version complète ou anonymisée.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/captures/anonyme-sombre.webp">
  <img src="docs/captures/anonyme-clair.webp" alt="Le même cours anonymisé : l’app compte les passages masqués, rappelle de relire, et remplace un nom par [PERSONNE 1].">
</picture>

## Ce qu’elle ne fait pas bien

L’app est en version d’essai. Relisez toujours le texte avant de vous en servir.

- Elle se trompe sur des mots, surtout quand le son est mauvais ou que deux personnes parlent en même temps.
- Elle confond parfois deux voix qui se ressemblent.
- **L’anonymisation laisse passer des noms.** Elle garde aussi les grandes villes, et une personne peut se reconnaître à ce qu’on dit d’elle. Relisez avant de confier un texte à un service en ligne.

## Installer

| | Mac | Windows |
|---|---|---|
| **Fichier** | `.dmg`, 130 Mo | `.exe`, 129 Mo |
| **Il vous faut** | une puce Apple (M1 ou plus récent), macOS 14.2 ou plus récent | Windows 10 ou 11, 64 bits |

Prenez le fichier dans la [dernière version](../../releases/latest), pas « Source code ». Au premier usage, l’app télécharge son modèle de transcription (60 à 574 Mo selon l’ordinateur) et 35 Mo de compléments. Elle fonctionne ensuite sans connexion.

L’app n’est pas encore signée auprès d’Apple ni de Microsoft. Votre ordinateur affiche donc un avertissement au premier lancement.

<details>
<summary><b>L’ouvrir sur Mac</b></summary>

1. Glissez l’app dans Applications, puis éjectez le disque.
2. Ouvrez l’app. À l’avertissement, cliquez sur **Terminé**, pas sur « Placer dans la corbeille ».
3. Dans Réglages Système, ouvrez **Confidentialité et sécurité** et cliquez sur **Ouvrir quand même**.
4. Donnez le mot de passe d’un compte administrateur, puis confirmez.

</details>

<details>
<summary><b>L’ouvrir sur Windows</b></summary>

1. À « Windows a protégé votre ordinateur », cliquez sur **Informations complémentaires**.
2. Cliquez sur **Exécuter quand même**. L’installation se fait dans votre compte, sans droits d’administrateur.

</details>

## Vos données

- Tout est rangé dans `Documents/Expect Transcription`, un dossier par enregistrement, lisible sans l’app. Si OneDrive ou iCloud sauvegarde votre dossier Documents, vos enregistrements partent avec lui.
- L’app ne mesure rien et ne cherche pas seule les nouvelles versions. Ses protections et leurs limites sont décrites dans [SECURITY.md](SECURITY.md).
- **Prévenez les personnes avant d’enregistrer.** Enregistrer sans leur accord des paroles privées ou confidentielles est puni par la loi (en France, article 226-1 du Code pénal).

## Aider

Un essai sur votre ordinateur, avec son modèle et le temps de transcription, est déjà très utile. Racontez-le dans un [ticket](../../issues/new/choose) ou à nicolas.naiditch@expectpatient.com, sans jamais joindre l’enregistrement d’une personne réelle.

Pour toucher au code :

```sh
git clone https://github.com/NicolasNaiditch/expect-transcription.git
cd expect-transcription
npm ci
npm run verifier
```

[Où est quoi dans le code](docs/ARCHITECTURE.md) · [Proposer une modification](CONTRIBUTING.md) · [Construire sur Mac](docs/construire-mac.md) · [Construire sur Windows](docs/construire-windows.md)

## Licence

Le code est sous licence [MIT](LICENSE). Le nom, le logo et les icônes d’ExpectPatient n’en font pas partie et ne se réutilisent pas sans autorisation. L’app s’appuie sur Electron, whisper.cpp, sherpa-onnx et des modèles Whisper, Silero, pyannote et CAM++, qui gardent [leurs licences](vendor/LICENCES-TIERS.txt).

Conçue par Nicolas Naïditch ([ExpectPatient](https://www.expectpatient.com/)) et développée avec l’assistance de Claude Code, sous sa supervision.

---

**In English.** Free, offline speech-to-text for Mac (Apple Silicon) and Windows. Record or drop a file, get the text on your own computer, with speakers and an anonymized version to proofread. No account, nothing uploaded. The interface is in French.
