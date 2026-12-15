// Repérage des locuteurs, sans lancer sherpa-onnx : lecture de sa sortie, attribution des voix sur une ou deux
// pistes, séparation des pistes, texte avec les noms. Sons fictifs fabriqués ici.
//   node --test tests/locuteurs.test.cjs
const Module = require('node:module');
const stub = require('./stubs/electron');
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'electron' ? stub : load.call(this, request, ...rest); };
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const diarizer = require('../main/diarizer');

const segments = [
  { debut: 0, fin: 4, texte: 'Bonjour à tous.' },
  { debut: 4, fin: 9, texte: 'Je reprends le calendrier.' },
  { debut: 9.2, fin: 12, texte: 'Une question, s’il vous plaît.' },
  { debut: 12, fin: 15, texte: 'Oui, allez-y.' }
];

test('la sortie de sherpa-onnx est lue, le reste ignoré', () => {
  const turns = diarizer.parse('Started\n0.318 -- 6.865 speaker_00\n7.000 -- 9.100 speaker_01\nbruit\n9.1 -- 8 speaker_02\n');
  assert.deepEqual(turns, [{ debut: 0.318, fin: 6.865, voix: 0 }, { debut: 7, fin: 9.1, voix: 1 }]);
});

// Mêmes passages, quatre fois plus longs : des voix qui parlent assez pour être gardées.
const longer = segments.map(s => ({ ...s, debut: s.debut * 4, fin: s.fin * 4 }));

test('les anciens blocs qui traversent plusieurs voix restent à vérifier ; les autres gardent leur identité', () => {
  const turns = [{ debut: 0, fin: 34, voix: 3 }, { debut: 34, fin: 50, voix: 1 }, { debut: 50, fin: 60, voix: 3 }];
  const { segments: out, locuteurs } = diarizer.assign(longer, { voix: turns }, null);
  assert.deepEqual(out.map(s => s.locuteur), ['v1', undefined, 'v2', undefined]);
  assert.equal(out[1].attribution,'a_verifier');assert.equal(out[1].texte,longer[1].texte);
  assert.deepEqual(locuteurs, [{ id: 'v1', groupe: 'voix', nom: 'Voix 1' }, { id: 'v2', groupe: 'voix', nom: 'Voix 2' }]);
});

test('deux pistes : le côté vient de la piste la plus forte, les voix ne se mélangent pas', () => {
  const tours = { ordinateur: [{ debut: 0, fin: 36, voix: 0 }, { debut: 48, fin: 60, voix: 1 }], micro: [{ debut: 36, fin: 48, voix: 0 }] };
  const { segments: out, locuteurs } = diarizer.assign(longer, tours, ['ordinateur', 'ordinateur', 'micro', 'ordinateur']);
  assert.deepEqual(out.map(s => s.locuteur), ['o1', 'o1', 'm1', 'o2']);
  assert.deepEqual(locuteurs.map(v => v.nom), ['Ordinateur 1', 'Micro 1', 'Ordinateur 2']);
  // Un passage sans voix trouvée garde son côté, sans identité déduite.
  const lone = diarizer.assign([{ debut: 20, fin: 21, texte: 'Hm.' }], { ordinateur: [], micro: [] }, ['micro']);
  assert.deepEqual(lone.locuteurs, []);assert.equal(lone.segments[0].provenance,'micro');
});

test('une question de quatre secondes garde son identité, sans rattachement automatique', () => {
  const long = Array.from({ length: 12 }, (_, i) => ({ debut: i * 5, fin: i * 5 + 4.5, texte: `Passage ${i}.` }));
  // Voix 0 : 54 s ; voix 1 : 4,5 s, au milieu ; voix 2 : 4,5 s.
  const turns = [{ debut: 0, fin: 25, voix: 0 }, { debut: 25, fin: 29.5, voix: 1 }, { debut: 30, fin: 50, voix: 0 }, { debut: 50, fin: 54.5, voix: 2 }, { debut: 55, fin: 60, voix: 0 }];
  const { segments: out, locuteurs } = diarizer.assign(long, { voix: turns }, null);
  assert.deepEqual(locuteurs.map(v => v.nom), ['Voix 1','Voix 2','Voix 3']);
  assert.equal(out[5].locuteur,'v2');assert.equal(out[10].locuteur,'v3');
  // Deux vraies voix de longueur comparable restent deux.
  const two = diarizer.assign(long, { voix: [{ debut: 0, fin: 30, voix: 0 }, { debut: 30, fin: 60, voix: 1 }] }, null);
  assert.deepEqual(two.locuteurs.map(v => v.nom), ['Voix 1', 'Voix 2']);
});

test('renommer conserve les homonymes et les identités d’origine', () => {
  const value = { locuteurs: [{ id: 'm1', groupe: 'micro', nom: 'Micro 1' }, { id: 'o1', groupe: 'ordinateur', nom: 'Ordinateur 1' }, { id: 'm2', groupe: 'micro', nom: 'Micro 2' }],
    segments: [{ locuteur: 'm1', texte: 'a' }, { locuteur: 'o1', texte: 'b' }, { locuteur: 'm2', texte: 'c' }] };
  const out = diarizer.rename(value, { m1: 'Nicolas', m2: ' nicolas ', o1: '' , x9: 'Intrus' });
  assert.deepEqual(out.locuteurs.map(v => [v.id, v.nom]), [['m1', 'Nicolas'], ['o1', 'Ordinateur 1'], ['m2','nicolas']]);
  assert.deepEqual(out.segments.map(s => s.locuteur), ['m1', 'o1', 'm2']);
  assert.equal(diarizer.rename(value, { o1: 'x'.repeat(80) }).locuteurs[1].nom.length, 60);
});

test('pistes stéréo séparées en deux WAV mono, et côté le plus fort de chaque passage', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'locuteurs-')), stereo = path.join(folder, 'pistes.wav');
  const frames = 16000 * 15, data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i += 1) {
    const t = i / 16000, tone = Math.round(6000 * Math.sin(2 * Math.PI * 220 * t));
    data.writeInt16LE(t < 9 || t >= 12 ? tone : 0, i * 4);        // l'ordinateur parle, sauf de 9 à 12 s
    data.writeInt16LE(t >= 9 && t < 12 ? tone : 30, i * 4 + 2);   // le micro, de 9 à 12 s
  }
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22); header.writeUInt32LE(16000, 24); header.writeUInt32LE(64000, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  fs.writeFileSync(stereo, Buffer.concat([header, data]));
  assert.deepEqual(diarizer.loudestSide(stereo, segments), ['ordinateur', 'ordinateur', 'micro', 'ordinateur']);
  diarizer.splitTracks(stereo, path.join(folder, 'g.wav'), path.join(folder, 'd.wav'));
  for (const name of ['g.wav', 'd.wav']) {
    const wav = fs.readFileSync(path.join(folder, name));
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.readUInt32LE(40), frames * 2);
    assert.equal(wav.length, 44 + frames * 2);
  }
  assert.equal(fs.readFileSync(path.join(folder, 'd.wav')).readInt16LE(44), 30);
  fs.rmSync(folder, { recursive: true });
});

test('texte lisible : le nom à chaque changement de voix, rien sans locuteurs', () => {
  const labelled = segments.map((s, i) => ({ ...s, locuteur: ['o1', 'o1', 'm1', 'o1'][i] }));
  const text = diarizer.plainText(labelled, [{ id: 'o1', nom: 'Professeure' }, { id: 'm1', nom: 'Micro 1' }]);
  assert.equal(text, 'Professeure : Bonjour à tous. Je reprends le calendrier.\n\nMicro 1 : Une question, s’il vous plaît.\n\nProfesseure : Oui, allez-y.\n');
  assert.equal(diarizer.plainText(segments), 'Bonjour à tous. Je reprends le calendrier. Une question, s’il vous plaît. Oui, allez-y.\n');
});
test('un passage sans tour acoustique garde sa source, sans créer une voix fantôme',()=>{
 const rows=[{debut:0,fin:4,texte:'Bonjour'},{debut:6,fin:8,texte:'Passage incertain'},{debut:10,fin:14,texte:'Reprise'}];
 const out=diarizer.assign(rows,{ordinateur:[{debut:0,fin:4,voix:0},{debut:10,fin:14,voix:0}]},rows.map(()=>'ordinateur'));
 assert.equal(out.locuteurs.length,1);assert.equal(out.segments[1].locuteur,undefined);assert.equal(out.segments[1].provenance,'ordinateur');assert.equal(out.segments[1].attribution,'a_verifier');
});

test('tours de parole : une pause de plus de 2 s ou 2 min de parole ouvrent un nouveau paragraphe, le nom ne se répète pas', () => {
  const lecture = [{ debut: 0, fin: 5, locuteur: 'o1', texte: 'Premier point.' }, { debut: 9, fin: 14, locuteur: 'o1', texte: ' Après une pause.' },
    ...Array.from({ length: 30 }, (_, i) => ({ debut: 14 + i * 5, fin: 19 + i * 5, locuteur: 'o1', texte: `Phrase ${i}.` }))];
  const text = diarizer.plainText(lecture, [{ id: 'o1', nom: 'Professeure' }]);
  const paragraphs = text.trim().split('\n\n');
  assert.equal(paragraphs.length, 3);
  assert.equal(paragraphs[0], 'Professeure : Premier point.');
  assert.ok(paragraphs[1].startsWith('Après une pause. Phrase 0.') && !paragraphs[1].includes('Professeure'));
  assert.ok(!paragraphs[2].includes('Professeure') && paragraphs[2].endsWith('Phrase 29.'));
});

// Mots de whisper.cpp étirés sur le silence entre deux tours (essai sur PC du 9 décembre 2026) : ils ne coupent plus
// la phrase en « Non attribué ».
const said = (texte, debut, fin) => ({ texte, debut, fin });
function passage(mots) { return { debut: mots[0].debut, fin: mots.at(-1).fin, texte: mots.map(m => m.texte).join('').trim(), mots }; }
const lire = out => out.map(s => `${s.locuteur || '?'}:${s.texte}`);

test('un mot étiré sur le silence reste avec sa phrase : la fin avec la voix d’avant, le début avec celle d’après', () => {
  const turns = [{ debut: 0, fin: 3.9, voix: 0 }, { debut: 6.1, fin: 9, voix: 1 }];
  const mots = [said(' Il', 0, .3), said(' faut', .3, .6), said(' vérifier', .6, 3.5), said(' avant', 3.5, 3.8), said(' de', 3.8, 3.85),
    said(' l’envoyer.', 3.85, 5.2), said(' Attends,', 5.2, 6.4), said(' je', 6.4, 6.6), said(' reprends.', 6.6, 7.2)];
  const { segments: out } = diarizer.assign([passage(mots)], { voix: turns }, null);
  assert.deepEqual(lire(out), ['v1:Il faut vérifier avant de l’envoyer.', 'v2:Attends, je reprends.']);
  assert.equal(out[0].attribution_estimee, true);
  assert.equal(out.some(s => s.attribution === 'a_verifier'), false);
});

test('une phrase d’un seul mot dans le silence entre deux voix reste à vérifier', () => {
  const turns = [{ debut: 0, fin: 2, voix: 0 }, { debut: 5, fin: 7, voix: 1 }];
  const mots = [said(' Bonjour.', 0, 1.9), said(' Oui.', 1.9, 4.9), said(' Merci.', 5, 6)];
  const { segments: out } = diarizer.assign([passage(mots)], { voix: turns }, null);
  assert.deepEqual(lire(out), ['v1:Bonjour.', '?:Oui.', 'v2:Merci.']);
});

test('chevauchement : un mot se rattache à la seule voix de sa phrase ; une phrase partagée reste à vérifier', () => {
  const turns = [{ debut: 0, fin: 6.3, voix: 0 }, { debut: 2, fin: 3, voix: 1 }, { debut: 6, fin: 9, voix: 1 }];
  const seule = [said(' Le', 2.1, 2.3), said(' rendez-vous', 2.3, 2.9), said(' est', 3.1, 3.3), said(' fixé.', 3.3, 4)];
  const partagee = [said(' Mardi,', 4.1, 4.5), said(' nous', 4.5, 5.9), said(' et', 5.9, 6.3), said(' non.', 6.4, 6.8)];
  const { segments: out } = diarizer.assign([passage(seule), passage(partagee)], { voix: turns }, null);
  assert.deepEqual(lire(out), ['v1:Le rendez-vous est fixé.', 'v1:Mardi, nous', '?:et', 'v2:non.']);
  assert.equal(out[0].attribution_estimee, true);
  assert.equal(out[2].plusieurs_voix, true);
});

test('une phrase coupée par la fin d’un passage de whisper se raccorde comme à l’intérieur', () => {
  const turns = [{ debut: 0, fin: 3, voix: 0 }, { debut: 5, fin: 8, voix: 1 }];
  const premier = passage([said(' Il', 0, .4), said(' faut', .4, 2.8)]);
  const second = passage([said(' vérifier.', 2.8, 4.6), said(' Oui,', 4.6, 5.4), said(' d’accord.', 5.4, 6)]);
  const { segments: out } = diarizer.assign([premier, second], { voix: turns }, null);
  assert.deepEqual(lire(out), ['v1:Il faut', 'v1:vérifier.', 'v2:Oui, d’accord.']);
});

// Whisper avance les horaires des premiers mots d'une réplique (banc du 15 décembre 2026) : « Moi c’est beaucoup » tombait
// dans le tour d'avant et la phrase se coupait entre deux voix.
test('les premiers mots d’une phrase rejoignent la voix du reste de la phrase quand ce reste est plus long', () => {
  const turns = [{ debut: 0, fin: 3.3, voix: 0 }, { debut: 3.5, fin: 8, voix: 1 }];
  const mots = [said(' Ce', 0, .3), said(' n’est', .3, .6), said(' pas', .6, .9), said(' tenable.', .9, 1.6), said(' Moi', 1.6, 1.8),
    said(' c’est', 1.8, 2), said(' beaucoup', 2, 3.6), said(' plus,', 3.6, 4), said(' surtout', 4, 4.4), said(' en', 4.4, 4.6),
    said(' fin', 4.6, 4.8), said(' d’année.', 4.8, 5.4)];
  const { segments: out } = diarizer.assign([passage(mots)], { voix: turns }, null);
  assert.deepEqual(lire(out), ['v1:Ce n’est pas tenable.', 'v2:Moi c’est beaucoup plus, surtout en fin d’année.']);
  assert.equal(out[1].attribution_estimee, true);
  assert.equal(out[0].attribution_estimee, undefined);
});

test('la fin d’une phrase ne passe jamais à la voix de son début, même plus courte', () => {
  const turns = [{ debut: 0, fin: 3, voix: 0 }, { debut: 3.1, fin: 6, voix: 1 }];
  const mots = [said(' Je', 0, .3), said(' pense', .3, .8), said(' que', .8, 1), said(' le', 1, 1.2), said(' dossier', 1.2, 2),
    said(' est', 2, 2.9), said(' complet.', 3.2, 4)];
  const { segments: out } = diarizer.assign([passage(mots)], { voix: turns }, null);
  assert.deepEqual(lire(out), ['v1:Je pense que le dossier est', 'v2:complet.']);
});
