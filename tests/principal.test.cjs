// Processus principal sous Node, sur Mac comme sous Windows : node --test tests/principal.test.cjs
// Le substitut remplace toujours le vrai paquet `electron`, même installé dans node_modules.
const Module = require('node:module');
const stub = require('./stubs/electron');
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? stub : load.call(this, request, ...rest); };
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const electron = require('electron');
const recorder = require('../main/recorder');
const library = require('../main/library');
const models = require('../main/models');

test('un enregistrement coupé net garde un WAV lisible et passe « interrompu »', () => {
  const info = library.create({ title: 'Cours / coupé : test', source: 'ecran', sounds: { ordinateur: true, micro: true } });
  assert.ok(!info.id.includes('/') && info.id.includes('Cours'));
  recorder.start(info.id, library.file(info.id, 'video'), library.file(info.id, 'audio'));
  recorder.appendVideo(info.id, new Uint8Array([1, 2, 3]).buffer);
  recorder.appendAudio(info.id, new Int16Array(16000 * 3).buffer);
  // Pas de finish : on simule l'arrêt brutal puis le redémarrage.
  library.repair(recorder.fixWav);
  const item = library.get(info.id);
  assert.equal(item.etat, 'interrompu');
  assert.equal(item.duree_s, 3);
  const header = fs.readFileSync(library.file(info.id, 'audio')).subarray(0, 44);
  assert.equal(header.toString('ascii', 0, 4), 'RIFF');
  assert.equal(header.readUInt32LE(40), 16000 * 3 * 2);
  // Le processus « redémarré » n'existe pas ici : on ferme la session laissée ouverte par l'arrêt simulé.
  recorder.finish(info.id);
});

test('ordinateur et micro : deux pistes stéréo alignées sur le mélange, relisibles après un arrêt brutal', () => {
  const info = library.create({ title: 'Deux sons', source: 'son', sounds: { ordinateur: true, micro: true }, image: false });
  const tracks = library.file(info.id, 'pistes');
  recorder.start(info.id, library.file(info.id, 'video'), library.file(info.id, 'audio'), tracks);
  for (let i = 0; i < 4; i += 1) {
    recorder.appendAudio(info.id, new Int16Array(8000).buffer);
    recorder.appendTracks(info.id, new Int16Array(16000).fill(i).buffer);
  }
  // Arrêt brutal : les deux en-têtes sont refaits, chacun avec son nombre de voies.
  library.repair(recorder.fixWav);
  const mix = fs.readFileSync(library.file(info.id, 'audio')).subarray(0, 44), both = fs.readFileSync(tracks).subarray(0, 44);
  assert.equal(mix.readUInt16LE(22), 1);
  assert.equal(both.readUInt16LE(22), 2);
  assert.equal(both.readUInt16LE(32), 4);
  assert.equal(both.readUInt32LE(40), 2 * mix.readUInt32LE(40));
  assert.ok(library.get(info.id).fichiers.pistes > 44);
  recorder.finish(info.id);
  // Un seul son : aucun fichier de pistes n'est créé.
  const solo = library.create({ title: 'Micro seul', source: 'son', sounds: { micro: true }, image: false });
  recorder.start(solo.id, library.file(solo.id, 'video'), library.file(solo.id, 'audio'), library.file(solo.id, 'pistes'));
  recorder.appendAudio(solo.id, new Int16Array(8000).buffer);
  recorder.finish(solo.id);
  assert.equal(fs.existsSync(library.file(solo.id, 'pistes')), false);
});

test('après la transcription, les pistes sont archivées sans perte avant retrait des WAV', async () => {
  const info = library.create({ title: 'À compresser', source: 'son', sounds: { ordinateur: true, micro: true }, image: false });
  recorder.start(info.id, library.file(info.id, 'video'), library.file(info.id, 'audio'), library.file(info.id, 'pistes'));
  recorder.appendVideo(info.id, new Uint8Array(4096).buffer);
  for (let i = 0; i < 6; i += 1) { recorder.appendAudio(info.id, new Int16Array(8000).fill(1000 * i).buffer); recorder.appendTracks(info.id, new Int16Array(16000).buffer); }
  recorder.finish(info.id);
  const before = library.get(info.id), profile = library.peaks(info.id);
  await library.compact(info.id);
  const after = library.get(info.id);
  assert.equal(after.compacte, true);
  assert.ok(!fs.existsSync(library.file(info.id, 'audio')) && !fs.existsSync(library.file(info.id, 'pistes')));
  assert.equal(after.fichiers.video, 4096);
  assert.ok(after.octets < before.octets / 10);
  // Le lecteur garde son profil du son.
  assert.deepEqual(library.peaks(info.id), profile);
  // Sans fichier compressé à côté, rien n'est retiré.
  const bare = library.create({ title: 'Sans WebM', source: 'son', sounds: { micro: true }, image: false });
  recorder.start(bare.id, null, library.file(bare.id, 'audio'));
  recorder.appendAudio(bare.id, new Int16Array(16000).buffer);
  recorder.finish(bare.id);
  await library.compact(bare.id);
  assert.ok(fs.existsSync(library.file(bare.id, 'archive')) && library.get(bare.id).compacte);
  await library.prepareTracks(bare.id);assert.ok(fs.existsSync(library.file(bare.id,'audio')));
});

test('un identifiant qui sort de la bibliothèque est refusé', () => {
  assert.throws(() => library.get('../secret'), /inconnu/);
  assert.throws(() => library.file('..', 'video'), /inconnu/);
});

test('un lien symbolique vers un fichier ou un dossier hors de la bibliothèque est refusé', () => {
  const outside = path.join(electron.__base, 'hors-bibliotheque');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'canari.wav'), Buffer.alloc(4096, 1));
  fs.writeFileSync(path.join(outside, 'infos.json'), JSON.stringify({ id: 'x', titre: 'Canari', cree: new Date().toISOString() }));
  // Un média de l'enregistrement remplacé par un lien : ni le moteur ni le lecteur ne le suivent.
  const info = library.create({ title: 'Lien piégé', source: 'ecran', sounds: { ordinateur: true } });
  const audio = path.join(library.get(info.id).dossier, 'audio-16k.wav');
  fs.symlinkSync(path.join(outside, 'canari.wav'), audio);
  assert.throws(() => library.forEngine(info.id), /inconnu/);
  assert.throws(() => library.file(info.id, 'audio'), /inconnu/);
  // Un « enregistrement » qui n'est qu'un lien vers un dossier extérieur : ni listé, ni ouvert.
  const linked = path.join(path.dirname(library.get(info.id).dossier), 'Dossier lié');
  fs.symlinkSync(outside, linked, 'dir');
  assert.throws(() => library.get('Dossier lié'), /introuvable|inconnu/);
  assert.ok(!library.list().some(item => item.id === 'Dossier lié'));
  fs.rmSync(linked); fs.rmSync(audio);
});

test('la corbeille déplace le dossier sans l’effacer', async () => {
  const info = library.create({ title: 'À jeter', source: 'fenetre', sounds: {} });
  await library.trash(info.id);
  assert.ok(electron.__trashed.some(item => item.endsWith(info.id) && fs.existsSync(item)));
  assert.ok(!library.list().some(item => item.id === info.id));
});

test('un WAV déposé est rangé en Opus si la copie est complète et plus légère ; sinon la copie d’origine reste', () => {
  const wav = Buffer.alloc(44 + 64000, 0);
  wav.write('RIFF', 0, 'latin1'); wav.write('WAVE', 8, 'latin1');
  const deposit = name => { const source = path.join(electron.__base, name); fs.writeFileSync(source, wav); return library.importFile(source); };
  const light = deposit('Entretien léger.wav');
  assert.ok(library.compressible(light.id));
  fs.writeFileSync(library.file(light.id, 'copie'), Buffer.alloc(4000, 9));
  const adopted = library.adoptCopy(light.id, true);
  assert.equal(adopted.fichier_source, 'source.opus');
  assert.equal(fs.readFileSync(library.file(light.id, 'source')).length, 4000);
  assert.deepEqual(fs.readdirSync(library.get(light.id).dossier).sort(), ['infos.json', 'source.opus']);
  // Copie incomplète, ou plus lourde : retirée, le WAV reste.
  for (const [complete, bytes] of [[false, 4000], [true, 80000]]) {
    const item = deposit(`Entretien ${bytes}.wav`);
    fs.writeFileSync(library.file(item.id, 'copie'), Buffer.alloc(bytes, 9));
    assert.equal(library.adoptCopy(item.id, complete).fichier_source, 'source.wav');
    assert.deepEqual(fs.readdirSync(library.get(item.id).dossier).sort(), ['infos.json', 'source.wav']);
  }
  // Un fichier déjà compressé n'est pas recompressé.
  const mp3 = path.join(electron.__base, 'Mémo.mp3');
  fs.writeFileSync(mp3, Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200, 1)]));
  assert.equal(library.compressible(library.importFile(mp3).id), false);
});

test('fichier déposé : copié, cherché dans le texte, profil sonore ; ancien dossier repris', () => {
  const documents = electron.app.getPath('documents');
  // Version 0.1 : un dossier Documents/Transcrire est renommé une fois, s'il est seul.
  const current = path.join(documents, 'Expect Transcription'), old = path.join(documents, 'Transcrire');
  const kept = fs.existsSync(current) ? current + '.essai' : null;
  if (kept) fs.renameSync(current, kept);
  fs.mkdirSync(path.join(old, 'ancien'), { recursive: true });
  fs.writeFileSync(path.join(old, 'ancien', 'infos.json'), '{}');
  library.migrate();
  assert.ok(fs.existsSync(path.join(current, 'ancien')) && !fs.existsSync(old));
  fs.rmSync(current, { recursive: true });
  if (kept) fs.renameSync(kept, current);
  const source = path.join(electron.__base, 'Mémo du jour.m4a');
  const m4a = Buffer.alloc(2048, 1);
  m4a.write('ftypM4A ', 4, 'latin1');
  fs.writeFileSync(source, m4a);
  const renamed = path.join(electron.__base, 'faux.mp3');
  fs.writeFileSync(renamed, Buffer.alloc(64, 7));
  fs.writeFileSync(path.join(electron.__base, 'notes.docx'), 'x');
  assert.throws(() => library.importFile(path.join(electron.__base, 'notes.docx')), /pas pris en charge/);
  assert.throws(() => library.importFile(renamed), /aucun format accepté/);
  assert.throws(() => library.importFile('\\\\serveur\\partage\\cours.mp3'), /pas sur cet ordinateur/);
  assert.throws(() => library.importFile('relatif/cours.mp3'), /pas sur cet ordinateur/);
  // 8 décembre : un M4A nommé .mp3 entre, rangé sous son vrai format, avec son nom d'origine.
  const disguised = path.join(electron.__base, 'Entretien fictif.mp3');
  fs.writeFileSync(disguised, m4a);
  const real = library.importFile(disguised);
  assert.equal(path.extname(library.file(real.id, 'source')), '.m4a');
  assert.equal(real.nom_origine, 'Entretien fictif.mp3');
  assert.equal(real.depot_video, undefined);
  // Audit du 11 décembre : un MP4 de visio (marque isom ou mp42, image possible) nommé .mp3 ou .m4a était copié
  // entier, image comprise. Quel que soit son nom, il prend le chemin des vidéos : aucune copie, le son seul ensuite.
  for (const brand of ['isom', 'mp42']) {
    const video = Buffer.alloc(1914, 0);
    video.writeUInt32BE(24, 0); video.write('ftyp' + brand, 4, 'latin1');
    for (const extension of ['.mp3', '.m4a', '.mp4']) {
      const named = path.join(electron.__base, `Visio fictive ${brand}${extension}`);
      fs.writeFileSync(named, video);
      const item = library.importFile(named);
      assert.equal(item.depot_video, true, `${brand}${extension}`);
      assert.equal(item.fichier_source, undefined, `${brand}${extension}`);
      assert.ok(!fs.readdirSync(path.dirname(library.file(item.id, 'json'))).some(name => name.startsWith('source')), `${brand}${extension}`);
      assert.equal(library.compressible(item.id), true);
    }
  }
  // Un vrai M4A nommé .mp4 reste un son : copié tel quel, sans détour par le chemin des vidéos.
  const m4aAsMp4 = path.join(electron.__base, 'Mémo fictif.mp4');
  fs.writeFileSync(m4aAsMp4, m4a);
  const sound = library.importFile(m4aAsMp4);
  assert.equal(sound.depot_video, undefined);
  assert.equal(sound.fichier_source, 'source.m4a');
  const info = library.importFile(source);
  assert.equal(info.etat, 'preparation');
  assert.equal(fs.readFileSync(library.file(info.id, 'source')).length, 2048);
  assert.equal(info.titre, 'Mémo du jour');
  recorder.start(info.id, null, library.file(info.id, 'audio'));
  const tone = new Int16Array(16000 * 2).map((_, i) => Math.round(8000 * Math.sin(i / 8) * (i < 16000 ? 1 : 0.2)));
  recorder.appendAudio(info.id, tone.buffer);
  recorder.finish(info.id);
  assert.equal(library.forEngine(info.id), library.file(info.id, 'audio'));
  const peaks = library.peaks(info.id, 10);
  assert.equal(peaks.length, 10);
  assert.ok(peaks[0] > peaks[9]);
  fs.writeFileSync(library.file(info.id, 'text'), 'Mémo du jour\n\nLa prévalence augmente quand la durée de la maladie s’allonge.\n');
  const found = library.search('PREVALENCE');
  assert.equal(found.length, 1);
  assert.match(found[0].extrait, /prévalence augmente/);
});

test('téléchargement : reprise par plages d’octets, empreinte vérifiée, fichier faux écarté', async () => {
  const payload = crypto.randomBytes(300_000), good = crypto.createHash('sha256').update(payload).digest('hex');
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.headers.range || 'complet');
    const match = /bytes=(\d+)-/.exec(request.headers.range || '');
    const start = match ? Number(match[1]) : 0;
    response.writeHead(match ? 206 : 200, { 'Content-Length': payload.length - start, ...(match ? { 'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}` } : {}) });
    response.end(payload.subarray(start));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
  const url = `http://127.0.0.1:${server.address().port}/modele.bin`;
  const vad = models.catalog.detection_parole, rapide = models.catalog.modeles.find(model => model.id === 'rapide');
  Object.assign(vad, { url, octets: payload.length, sha256: good, fichier: 'vad-test.bin' });
  Object.assign(rapide, { url, octets: payload.length, sha256: good, fichier: 'rapide-test.bin' });
  // Les complements (repérage des locuteurs) viennent du même serveur local : jamais les vrais modèles d'Internet.
  models.catalog.locuteurs.forEach((item, index) => Object.assign(item, { url, octets: payload.length, sha256: good, fichier: `locuteurs-${index}-test.bin` }));
  // Un fichier partiel existe déjà : seule la suite est demandée.
  const folder = (await models.status()).dossier;
  fs.writeFileSync(path.join(folder, 'rapide-test.bin.part'), payload.subarray(0, 100_000));
  const steps = [];
  const status = await models.download('rapide', progress => steps.push(progress.etape));
  assert.ok(requests.includes('bytes=100000-'), requests.join(','));
  assert.ok(status.modeles.find(model => model.id === 'rapide').installe);
  assert.ok(steps.includes('verification') && steps.at(-1) === 'installe');
  assert.ok((await models.vadPath()).chemin);
  assert.ok((await models.speakerPaths()).chemins.empreinte.endsWith('locuteurs-1-test.bin'));
  assert.equal((await models.status()).locuteurs.installe, true);
  assert.ok(await models.verifiedPath('rapide'));
  // Remplacé après sa première vérification, même taille et même marque : le moteur ne le reçoit pas.
  const altered = Buffer.from(payload); altered[0] ^= 1;
  fs.writeFileSync(path.join(folder, 'rapide-test.bin'), altered);
  await assert.rejects(models.verifiedPath('rapide'), /modifié/);
  // La détection de la parole changée est écartée ; la transcription peut se faire sans elle.
  fs.writeFileSync(path.join(folder, 'vad-test.bin'), altered);
  assert.deepEqual(await models.vadPath(), { chemin: null, ecarte: true });
  assert.equal((await models.status()).detection_parole.installe, false);
  // Une empreinte attendue différente : le fichier reçu est écarté, rien n'est installé.
  // Léger, proposé partout : Précis est refusé d'avance sur un ordinateur sans puce Apple (Windows de GitHub).
  const leger = models.catalog.modeles.find(model => model.id === 'leger');
  Object.assign(leger, { url, octets: payload.length, sha256: '0'.repeat(64), fichier: 'leger-test.bin' });
  await assert.rejects(models.download('leger', () => {}), /ne correspond pas/);
  assert.ok(!fs.existsSync(path.join(folder, 'leger-test.bin')) && !fs.existsSync(path.join(folder, 'leger-test.bin.part')));
  } finally { server.close(); }
});

// 9 décembre 2026 : la version GitHub d'un fichier des voix a été remplacée chez son auteur (1 octet de plus),
// et tout premier téléchargement s'arrêtait. Une adresse qui n'est pas figée à un commit peut changer sous l'app.
test('chaque adresse du catalogue est figée à un commit', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'modeles.json'), 'utf8'));
  const items = [catalog.detection_parole, ...catalog.locuteurs, ...catalog.modeles];
  assert.equal(items.length, 6);
  for (const item of items) {
    assert.match(item.url, /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[^/?#]+$/, item.id);
    assert.match(item.sha256, /^[0-9a-f]{64}$/, item.id);
    assert.ok(Number.isInteger(item.octets) && item.octets > 0, item.id);
  }
});

test('icône Windows : un seul .ico pour l’app, l’installeur et la désinstallation, lisible de 16 à 256 px', () => {
  const build = require('../package.json').build;
  for (const icon of [build.win.icon, build.nsis.installerIcon, build.nsis.uninstallerIcon, build.nsis.installerHeaderIcon]) assert.equal(icon, 'build/icon.ico');
  const ico = fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.ico'));
  assert.equal(ico.readUInt16LE(2), 1, 'en-tête ICO');
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => ico[6 + index * 16] || 256).sort((a, b) => a - b);
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
});

test('téléchargement : les erreurs réseau disent quoi essayer, un fichier étranger n’est jamais importé', async () => {
  assert.match(models.networkError(new Error('net::ERR_INTERNET_DISCONNECTED')).message, /connexion à Internet s’est coupée.*Reprendre.*ERR_INTERNET_DISCONNECTED/);
  assert.match(models.networkError(new Error('net::ERR_CERT_AUTHORITY_INVALID')).message, /réseau bloque le site des modèles.*partage de connexion/);
  assert.match(models.networkError(new Error('net::ERR_FAILED')).message, /interrompu.*Reprendre/);
  const pause = Object.assign(new Error('arrêté'), { name: 'AbortError' });
  assert.equal(models.networkError(pause), pause);
  const plain = new Error('autre');
  assert.equal(models.networkError(plain), plain);
  const stranger = path.join(electron.__base, 'pas-un-modele.bin');
  fs.writeFileSync(stranger, Buffer.alloc(1234));
  await assert.rejects(models.importFile('rapide', [stranger]), /n’est ni le modèle Rapide ni l’un de ses compléments/);
});

test('réglages du système : chaque bouton du studio mène quelque part, sur Mac comme sous Windows (constat G03)', () => {
  const { SETTINGS } = require('../main/capture');
  const studio = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'studio.js'), 'utf8');
  const used = new Set([...studio.matchAll(/action: ?'([a-z]+)'/g)].map(m => m[1]));
  for (const kind of ['micro', 'ecran']) used.add(kind);
  for (const platform of ['darwin', 'win32']) for (const kind of used) assert.ok(SETTINGS[platform][kind], `${platform} : ${kind}`);
  assert.equal(SETTINGS.win32.son, 'ms-settings:sound');
});
