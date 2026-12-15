// Signe l'app Mac construite (dist/mac-arm64) avec un certificat de signature de code du Trousseau au lieu
// de la signature ad hoc, puis refait le DMG depuis cette app. macOS rattache les autorisations (micro, écran
// et son du système) à « identifiant + certificat » : elles survivent alors aux mises à jour. Pour le Mac qui
// détient le certificat ; une diffusion signée demandera un Developer ID et la notarisation.
// Un certificat auto-signé n'est pas « approuvé » par security find-identity -v : la validation d'identité
// est donc désactivée, comme pour l'app de réunion (tools/signature.py).
//   npm run paquet:mac-local && node scripts/signer-mac-certificat.mjs ["Nom du certificat"]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { signAsync } from '@electron/osx-sign';

const root = path.resolve(import.meta.dirname, '..');
const identity = process.argv[2] || 'ExpectPatient signature locale';
const app = path.join(root, 'dist/mac-arm64/Expect Transcription.app');
const entitlements = path.join(root, 'build/entitlements.mac.local.plist');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

if (!fs.existsSync(app)) { console.error('App absente : lancer d’abord npm run paquet:mac-local.'); process.exit(2); }
if (!execFileSync('security', ['find-identity', '-p', 'codesigning'], { encoding: 'utf8' }).includes(`"${identity}"`)) {
  console.error(`Certificat « ${identity} » introuvable dans le Trousseau.`); process.exit(2);
}
await signAsync({
  app, identity, identityValidation: false, platform: 'darwin', preAutoEntitlements: false,
  binaries: [path.join(app, 'Contents/Resources/bin/whisper-cli')],
  optionsForFile: () => ({ hardenedRuntime: true, entitlements, timestamp: 'none' })
});
execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
execFileSync(path.join(root, 'node_modules/.bin/electron-builder'), ['--mac', 'dmg', '--arm64', '--prepackaged', app,
  '-c.mac.identity=null', '-c.mac.notarize=false', `-c.dmg.artifactName=Expect-Transcription-\${version}-Mac-Apple-Silicon-certificat-local.\${ext}`],
  { cwd: root, stdio: 'inherit' });
console.log(`Signée par « ${identity} » : dist/Expect-Transcription-${version}-Mac-Apple-Silicon-certificat-local.dmg`);
