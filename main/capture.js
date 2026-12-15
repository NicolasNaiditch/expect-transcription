// Chromium demande une source d’affichage pour ouvrir le son système. Aucun aperçu n’est demandé.
const { app, desktopCapturer, shell, systemPreferences } = require('electron');

let pending = null;
async function firstScreen() {
  const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  if (!list.length) throw new Error('Aucun écran trouvé pour capter le son de l’ordinateur.');
  return list[0];
}

function choose(screen) {
  pending = screen;
}

function install(session) {
  session.setDisplayMediaRequestHandler((_request, callback) => {
    const screen = pending;
    pending = null;
    callback(screen ? { video: screen, audio: 'loopback' } : {});
  });
}

async function askMicrophone() {
  return process.platform === 'darwin' ? systemPreferences.askForMediaAccess('microphone') : true;
}

const SETTINGS = {
  darwin: {
    micro: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
    ecran: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    son: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
  },
  // Windows n'a pas d'autorisation propre au son de l'ordinateur : la capture « loopback » suit la sortie audio
  // choisie. Le bon réglage est celui du son (constat G03 du 10 décembre 2026).
  win32: { micro: 'ms-settings:privacy-microphone', ecran: 'ms-settings:privacy-graphicsCaptureProgrammatic', son: 'ms-settings:sound' }
};

function openSettings(kind) {
  const url = Object.hasOwn(SETTINGS, process.platform) && Object.hasOwn(SETTINGS[process.platform], kind) ? SETTINGS[process.platform][kind] : null;
  if (url) shell.openExternal(url);
  return Boolean(url);
}

module.exports = { firstScreen, choose, install, askMicrophone, openSettings, SETTINGS };

async function audioOutput(){
  if(process.platform!=='darwin')return {status:'unavailable',aec_capability:'not_inferred'};
  const path=require('node:path'),fs=require('node:fs');
  const binary=app.isPackaged?path.join(process.resourcesPath,'bin','audio-output'):path.join(__dirname,'../vendor/mac/bin/audio-output');
  if(!fs.existsSync(binary))return {status:'unavailable',aec_capability:'not_inferred'};
  return new Promise(resolve=>require('node:child_process').execFile(binary,[],{timeout:3000,maxBuffer:16384},(error,stdout)=>{try{resolve(error?{status:'unavailable'}:JSON.parse(stdout));}catch{resolve({status:'unavailable'});}}));
}
module.exports.audioOutput=audioOutput;
