import edits from '../main/speaker-edits.js';
// Le texte en document Word : paquet ZIP valide, un paragraphe par tour de parole, caractères échappés,
// version anonymisée sans titre. Sur Mac, le fichier est relu par textutil, le convertisseur du système.
//   node --test tests/word.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { transcriptWord } from '../renderer/word.js';

const segments = [
  { debut: 0.5, fin: 4, locuteur: 'o1', texte: 'Bonjour à tous.' },
  { debut: 4, fin: 9, locuteur: 'o1', texte: ' Prévalence & incidence <rappel>.' },
  { debut: 9.2, fin: 12, locuteur: 'm1', texte: 'Une question, s’il vous plaît ?' },
  { debut: 125, fin: 130, locuteur: 'o1', texte: 'On reprend.' }
];
const names = new Map([['o1', 'Professeure'], ['m1', 'Thomas']]);

// Noms des fichiers du ZIP, lus dans son répertoire central.
function entries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names = [];
  for (let i = 0; i < count; i += 1) {
    const length = view.getUint16(at + 28, true);
    names.push(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length)));
    at += 46 + length;
  }
  return names;
}

function asText(bytes) {
  if (process.platform !== 'darwin') return null;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'word-')), file = path.join(folder, 'texte.docx');
  fs.writeFileSync(file, bytes);
  try { return execFileSync('/usr/bin/textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8' }); }
  finally { fs.rmSync(folder, { recursive: true }); }
}

test('un ZIP Word complet, relu par le système', () => {
  const bytes = transcriptWord({ titre: 'Cours d’épidémiologie', details: '3 novembre 2026 · 2 min · son', segments, names });
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  assert.deepEqual(entries(bytes).sort(), ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml']);
  const text = asText(bytes);
  if (text === null) return;
  assert.match(text, /Cours d’épidémiologie/);
  // Un tour par voix et par reprise après une pause : le nom, l'horaire, puis le texte d'un tenant.
  assert.match(text, /Professeure\s+00:00\s+Bonjour à tous\. Prévalence & incidence <rappel>\./);
  assert.match(text, /Thomas\s+00:09\s+Une question, s’il vous plaît \?/);
  assert.match(text, /Professeure\s+02:05\s+On reprend\./);
});

test('version anonymisée : ni titre ni détails', () => {
  const bytes = transcriptWord({ titre: 'Entretien avec Mme Kowalski', details: 'secret', segments, names: new Map([['o1', 'Ordinateur 1'], ['m1', 'Micro 1']]), anonyme: true });
  const text = asText(bytes) ?? new TextDecoder().decode(bytes);
  assert.ok(!text.includes('Kowalski') && !text.includes('secret'));
  assert.match(text, /TEXTE ANONYMISÉ/);
  if (process.platform === 'darwin') assert.match(text, /Ordinateur 1\s+00:00/);
});

test('sans voix repérées : l’horaire seul ouvre chaque paragraphe', () => {
  const plain = segments.map(({ locuteur, ...rest }) => rest);
  const text = asText(transcriptWord({ titre: 'Mémo', segments: plain }));
  if (text === null) return;
  assert.match(text, /00:00\s+Bonjour à tous\. Prévalence & incidence <rappel>\. Une question, s’il vous plaît \?\s+02:05\s+On reprend\./);
});

test('les noms corrigés et regroupés restent absents du Word anonymisé, même si le demandeur les fournit',()=>{
  let value=edits.edit({segments,locuteurs:[{id:'o1',groupe:'ordinateur',nom:'Ordinateur 1'},{id:'m1',groupe:'micro',nom:'Micro 1'}]},{type:'rename',names:{o1:'NomConfidentielAlpha',m1:'NomConfidentielBeta'}});
  value=edits.edit(value,{type:'merge',from:'m1',target:'o1'});
  value=edits.edit(value,{type:'create',name:'NomConfidentielGamma',segment_ids:['s00003']});
  const names=new Map(value.locuteurs.map(v=>[v.id,v.nom]));
  const text=asText(transcriptWord({titre:'TitreConfidentiel',segments:value.segments,names,anonyme:true}));
  if(text===null)return;
  assert.ok(!/NomConfidentiel|TitreConfidentiel/.test(text));assert.match(text,/Ordinateur 1/);assert.match(text,/Voix 1/);
});
