// Base commune avec l'app personnelle : fondation Atlas, jetons clairs/sombres et logo.
// La source reste dans web/ ; ici, une copie empreintée. `--verifier` échoue si elle a divergé.
// Hors du dépôt de l'assistant (dépôt public seul), web/ n'existe pas : la copie présente fait foi,
// contrôlée contre les empreintes de partage.json.
//   node scripts/partager.mjs            copie et écrit renderer/partage/partage.json
//   node scripts/partager.mjs --verifier code 1 si une copie diffère de sa source
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dirname, '..');
const web = path.resolve(app, '..', '..', 'web');
const target = path.join(app, 'renderer', 'partage');
const FILES = ['audio-output.js', 'speaker-editor.js', 'speaker-editor.css', 'foundation.css', 'theme.css', 'assets/expectpatient-mark.svg']
  .map(name => ({ name, source: path.join(web, name), destination: path.join(target, name) }));
FILES.push({ name: 'main/attribution.json', source: path.resolve(web, '../config/diarization.json'), destination: path.join(app, 'main/attribution.json') });
FILES.push({ name: 'tests/fixtures/speaker-attribution.json', source: path.resolve(web, '../tests/fixtures/speaker-attribution.json'), destination: path.join(app, 'tests/fixtures/speaker-attribution.json') });
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (!fs.existsSync(web)) {
  const receipt = JSON.parse(fs.readFileSync(path.join(target, 'partage.json'), 'utf8'));
  const differ = FILES.filter(file => !fs.existsSync(file.destination) || hash(file.destination) !== receipt.fichiers[file.name]);
  if (differ.length) { console.error('Copies modifiées depuis leur relevé :', differ.map(f=>f.name).join(', ')); process.exit(1); }
  console.log('Source web/ absente : copie présente gardée, conforme à partage.json.');
} else if (process.argv.includes('--verifier')) {
  const differ = FILES.filter(file => !fs.existsSync(file.destination) || hash(file.destination) !== hash(file.source));
  if (differ.length) { console.error('Copies à reprendre depuis leurs sources :', differ.map(f=>f.name).join(', ')); process.exit(1); }
  console.log('Base commune identique à web/ :', FILES.length, 'fichiers.');
} else {
  const receipt = { source: 'web/ de l’assistant de réunion', fichiers: {} };
  for (const file of FILES) {
    fs.mkdirSync(path.dirname(file.destination), { recursive: true });
    fs.copyFileSync(file.source, file.destination);
    receipt.fichiers[file.name] = hash(file.source);
  }
  fs.writeFileSync(path.join(target, 'partage.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log('Base commune copiée :', FILES.map(f=>f.name).join(', '));
}
