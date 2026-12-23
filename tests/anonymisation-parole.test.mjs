// Anonymisation de la parole transcrite, sur des bancs de phrases inventées (tests/fixtures/anonymisation-parole-*.mjs) :
// chaque cas identifiant doit être masqué, chaque phrase ordinaire doit ressortir intacte. Les cas que le moteur
// ne sait pas traiter sont nommés dans ANGLES_MORTS : l'essai échoue s'ils se mettent à passer, pour que la liste
// reste vraie.
//   node --test tests/anonymisation-parole.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { anonymiser } from '../renderer/anonymisation/anonymiser.js';

const BANCS = await Promise.all([1, 2, 3, 4].map(async n => ({ n, ...(await import(`./fixtures/anonymisation-parole-${n}.mjs`)) })));
const ANGLES_MORTS = new Set([
  '1 | commune en début de phrase',             // « Trappes, c’est là que j’ai grandi. » : aucune liste de communes
  '2 | commune en minuscules après « sur »',    // « je descends sur ancenis » : idem, et pas de majuscule
  '2 | prénom rare en minuscules en début de passage', // « théophane, lui, il… » : rien ne le distingue d'un mot courant
  // Banc 3, écrit à l'aveugle le 22 décembre 2026 : ce qui reste lisible.
  '3 | « deux fois 7 », paires séparées par des virgules', // un numéro dit avec des mots entre les chiffres
  '3 | mois d’abord, jour ensuite',              // « en mars 2019, le 12 exactement » : le jour est dit à part
  '3 | « tiret du 6 » et « at »',                // « at » entre deux virgules n'est pas reconnu comme un arobase
  '3 | « tout attaché », « chez », domaine corrigé', // un courriel expliqué plutôt que dicté
  '3 | prénom en minuscules au milieu de la phrase', // « nadège » : prénom absent de la liste, sans majuscule
  '3 | civilité et nom en deux mots, tout en minuscules', // « madame le goff » : se lit comme « madame le maire »
  '3 | commune en minuscules',                   // « à douarnenez » : aucune liste de communes
  '3 | commune en début de phrase',              // « Guingamp, c’est à vingt minutes » : idem
  '3 | code postal avec espace, puis le bourg',  // « 63 500 » sans rien qui l'annonce
  '3 | communes homonymes d’un mot courant ou d’une capitale' // « Vienne », gardée par les lexiques comme capitale
]);

export function passages(cas) {
  let t = 0;
  return cas.map(item => {
    const [texte, voix = 'a', pause = 0.3] = Array.isArray(item) ? item : [item];
    t += pause; const debut = t; t += Math.max(1, texte.split(' ').length * 0.35);
    return { debut, fin: t, texte, locuteur: voix, provenance: 'micro' };
  });
}
const sortie = (cas, options) => anonymiser(passages(cas), options).segments.map(segment => segment.texte).join(' ');

for (const banc of BANCS) {
  test(`banc ${banc.n} : ${banc.FUITES.length} cas identifiants`, () => {
    const restent = [], passent = [];
    for (const [classe, nom, cas, fuites, options] of banc.FUITES) {
      const texte = sortie(cas, options), cle = `${banc.n} | ${nom}`;
      const lisible = fuites.some(fuite => texte.toLowerCase().includes(fuite.toLowerCase()));
      if (lisible && !ANGLES_MORTS.has(cle)) restent.push(`${classe} | ${nom} → ${texte}`);
      if (!lisible && ANGLES_MORTS.has(cle)) passent.push(cle);
    }
    assert.deepEqual(restent, [], 'des données identifiantes restent lisibles');
    assert.deepEqual(passent, [], 'un angle mort déclaré est maintenant traité : le retirer de la liste');
  });
  test(`banc ${banc.n} : ${banc.GARDES.length} phrases ordinaires intactes`, () => {
    const abimees = banc.GARDES.map(phrase => [phrase, sortie([phrase])]).filter(([phrase, texte]) => texte !== phrase).map(([, texte]) => texte);
    assert.deepEqual(abimees, []);
  });
}

for (const banc of BANCS) {
  if (!banc.VOISINS) continue;
  test(`banc ${banc.n} : ${banc.VOISINS.length} voisinages, ce qui entoure un masque reste lisible`, () => {
    const perdus = banc.VOISINS.map(([nom, cas, lisibles, options]) => [nom, sortie(cas, options), lisibles])
      .filter(([, texte, lisibles]) => lisibles.some(lisible => !texte.includes(lisible))).map(([nom, texte]) => `${nom} → ${texte}`);
    assert.deepEqual(perdus, []);
  });
}

for (const banc of BANCS) {
  for (const extrait of banc.EXTRAITS || []) {
    test(`banc ${banc.n}, extrait « ${extrait.titre} » : rien ne fuit, rien d'ordinaire n'est masqué`, () => {
      const texte = sortie(extrait.passages, { noms: extrait.noms });
      assert.deepEqual(extrait.fuites.filter(fuite => texte.toLowerCase().includes(fuite.toLowerCase())), []);
      assert.deepEqual(extrait.intouchables.filter(passage => !texte.includes(passage)), []);
    });
  }
}

test('une transcription de deux heures se traite en moins de cinq secondes', () => {
  const phrases = BANCS.flatMap(banc => [...banc.GARDES, ...banc.FUITES.flatMap(cas => cas[2].map(item => Array.isArray(item) ? item[0] : item))]);
  const longue = []; while (longue.join(' ').split(' ').length < 25000) longue.push(...phrases);
  const depart = performance.now();
  anonymiser(passages(longue));
  assert.ok(performance.now() - depart < 5000);
});
