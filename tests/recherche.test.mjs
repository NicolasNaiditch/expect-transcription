// Recherche dans le texte d'un enregistrement : sans casse ni accents, d'un nœud de texte à l'autre.
//   node --test tests/recherche.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { etat, occurrences, plier } from '../renderer/recherche.js';

const lu = (pieces, hit) => {
  let text = '';
  for (let piece = hit.from.piece; piece <= hit.to.piece; piece += 1) {
    text += pieces[piece].slice(piece === hit.from.piece ? hit.from.offset : 0, piece === hit.to.piece ? hit.to.offset : undefined);
  }
  return text;
};

test('le pliage garde la place de chaque caractère', () => {
  for (const text of ['Hémoglobine glyquée', 'L’ÉCOLE, c’est où ?', 'cœur Straße İstanbul', 'a b\tc', 'été']) assert.equal(plier(text).length, text.length);
  assert.equal(plier('Hémoglobine L’ÉTÉ'), "hemoglobine l'ete");
});

test('sans casse ni accents, dans les deux sens', () => {
  const pieces = ['Mon hémoglobine glyquée est à sept. L’Hemoglobine, encore.'];
  assert.deepEqual(occurrences(pieces, 'hemoglobine').map(hit => lu(pieces, hit)), ['hémoglobine', 'Hemoglobine']);
  assert.deepEqual(occurrences(pieces, 'GLYQUÉE').map(hit => lu(pieces, hit)), ['glyquée']);
  assert.deepEqual(occurrences(pieces, "l'hemo").map(hit => lu(pieces, hit)), ['L’Hemo']);
});

test('une expression à cheval sur plusieurs mots horodatés', () => {
  const pieces = ['J’ai', ' mal', ' de', ' tête', ' depuis', ' lundi.'];
  const hits = occurrences(pieces, 'mal de tete');
  assert.equal(hits.length, 1);
  assert.equal(lu(pieces, hits[0]), 'mal de tête');
  assert.deepEqual(hits[0], { from: { piece: 1, offset: 1 }, to: { piece: 3, offset: 5 } });
  // Une occurrence qui finit avec un morceau s'arrête dans ce morceau, pas au début du suivant.
  assert.deepEqual(occurrences(pieces, 'mal')[0].to, { piece: 1, offset: 4 });
  // Plusieurs espaces dans la recherche ou dans le texte ne changent rien.
  assert.equal(occurrences(['mal  de   tête'], ' mal de  tete ').length, 1);
});

test('moins de deux caractères, ou un signe de ponctuation : rien, sans erreur', () => {
  assert.deepEqual(occurrences(['a b c'], 'a'), []);
  assert.deepEqual(occurrences(['a b c'], '  '), []);
  assert.deepEqual(occurrences(['prix (TTC) ? oui.'], '(ttc) ?').length, 1);
  assert.deepEqual(occurrences(['[PERSONNE 1] a dit'], '[personne 1]').length, 1);
});

test('la ligne d’état s’accorde', () => {
  assert.equal(etat('', 0, 0, null), '');
  assert.equal(etat('a', 0, 0, null), 'Tapez au moins deux caractères.');
  assert.equal(etat('zèbre', 0, 0, null), 'Aucun passage ne contient « zèbre ».');
  assert.equal(etat('mot', 1, 1, 0), '1 occurrence, surlignée dans le texte.');
  assert.equal(etat('mot', 3, 1, null), '3 occurrences dans 1 tour de parole, surlignées dans le texte. Entrée : la suivante.');
  assert.equal(etat('mot', 5, 2, null), '5 occurrences dans 2 tours de parole, surlignées dans le texte. Entrée : la suivante.');
  assert.equal(etat('mot', 5, 2, 1), 'Occurrence 2 sur 5. Entrée : la suivante, Maj + Entrée : la précédente.');
});
