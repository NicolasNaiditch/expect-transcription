// Préparation explicite du seul lecteur de métadonnées CoreAudio ; aucun flux audio.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
if(process.platform!=='darwin')throw Error('Ce lecteur de métadonnées est propre à macOS.');
const target=path.join(root,'vendor/mac/bin');fs.mkdirSync(target,{recursive:true});
const result=spawnSync('xcrun',['swiftc','-parse-as-library',path.join(root,'native/AudioOutput.swift'),'-o',path.join(target,'audio-output')],{stdio:'inherit'});process.exit(result.status??1);
