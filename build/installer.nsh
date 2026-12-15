; Expect Transcription s'installe toujours dans le compte de la personne : pas de page « Pour qui installer ? »,
; pas de demande de droits d'administrateur (« Éditeur inconnu » sur fond jaune), possible sur un PC prêté.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
; electron-builder teste « customInstallmode » (m minuscule) : alias au cas où les noms de macros distinguent la casse.
!ifmacrondef customInstallmode
  !macro customInstallmode
    !insertmacro customInstallMode
  !macroend
!endif
