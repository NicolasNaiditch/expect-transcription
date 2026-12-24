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

// Essai de rendu du 23 décembre 2026 : le même numéro redit autrement garde son repère, et la table n'a qu'une ligne.
test('un numéro redit avec une autre ponctuation ou fini par l’autre voix garde le même repère', () => {
  const ecrit = anonymiser(passages(['Mon numéro c’est le 06 12 34 56 78. Donc 06.12.34.56.78, c’est noté.']));
  assert.equal(ecrit.segments[0].texte, 'Mon numéro c’est le [TÉLÉPHONE 1]. Donc [TÉLÉPHONE 1], c’est noté.');
  assert.equal(ecrit.table.length, 1);
  const dicte = anonymiser(passages([['Alors c’est le zéro six, douze, trente-quatre, cinquante-six, soixante-dix-huit.', 'b'], ['Donc zéro six, douze, trente-quatre…', 'a'], ['Cinquante-six, soixante-dix-huit, oui.', 'b']]));
  assert.deepEqual(dicte.segments.map(segment => segment.texte), ['Alors c’est le [TÉLÉPHONE 1].', 'Donc [TÉLÉPHONE 1]', '[…], oui.']);
  assert.equal(dicte.table.length, 1);
  assert.equal(dicte.total, 2);
  // Un passage entièrement pris par la fin d'un numéro ne ressort pas vide.
  const entier = anonymiser(passages([['Mon numéro est le 06 12 34', 'a', 0.3], ['56 78', 'a', 1.5], ['Merci.', 'b']]));
  assert.deepEqual(entier.segments.map(segment => segment.texte), ['Mon numéro est le [TÉLÉPHONE 1]', '[…]', 'Merci.']);
});

// Relecture indépendante du 24 décembre 2026 : quatre fuites, dont deux que le moteur d'avant n'avait pas.
test('un numéro complet reste masqué devant un mot qui ressemble à une unité', () => {
  const lu = (items, noms) => anonymiser(passages(items), { noms }).segments.map(segment => segment.texte);
  // Le premier mot de l'autre voix ne compte rien.
  assert.deepEqual(lu([['Mon numéro c’est le 06 12 34 56 78', 'a'], ['Pas de problème, je note.', 'b']]), ['Mon numéro c’est le [TÉLÉPHONE 1]', 'Pas de problème, je note.']);
  assert.deepEqual(lu([['Mon numéro de sécu, c’est le 1 85 05 78 006 084 36', 'a'], ['Pas trop vite, s’il vous plaît.', 'b']]), ['Mon numéro de sécu, c’est le [NUMÉRO 1]', 'Pas trop vite, s’il vous plaît.']);
  assert.deepEqual(lu([['Mon code postal c’est le 43100', 'a'], ['Pas loin de chez moi.', 'b']]), ['Mon code postal c’est le [CODE POSTAL 1]', 'Pas loin de chez moi.']);
  // Dans la même phrase : un numéro annoncé, ou un téléphone entier, n'est pas un décompte.
  assert.deepEqual(lu(['Appelez-moi au 06 12 34 56 78 pas avant dix-huit heures.']), ['Appelez-moi au [TÉLÉPHONE 1] pas avant dix-huit heures.']);
  assert.deepEqual(lu(['Le 06 12 34 56 78 personne ne répond jamais.']), ['Le [TÉLÉPHONE 1] personne ne répond jamais.']);
  assert.deepEqual(lu(['Mon IBAN c’est FR76 3000 6000 0112 3456 7890 189 pas de problème.']), ['Mon IBAN c’est [NUMÉRO 1] pas de problème.']);
  assert.deepEqual(lu(['Le numéro de dossier 4471 pas encore traité.']), ['Le numéro de dossier [NUMÉRO 1] pas encore traité.']);
  assert.deepEqual(lu(['FR76 3000 6000 0112 3456 7890 189 pas de problème.']), ['[NUMÉRO 1] pas de problème.']);
  assert.deepEqual(lu(['Au 418 555 0199 pas de réponse.']), ['Au [TÉLÉPHONE 1] pas de réponse.']);
  // Un numéro dicté en morceaux, une date de naissance en chiffres : le mot de l'autre voix ne les défait pas.
  assert.deepEqual(lu([['Alors le 01 99 00', 'a'], ['Oui.', 'b'], ['58 62', 'a'], ['Pas de souci.', 'b']]), ['Alors le [TÉLÉPHONE 1]', '[…]', '[…]', 'Pas de souci.']);
  assert.deepEqual(lu([['Je suis née le 02 05 71', 'a'], ['Pas de souci.', 'b']]), ['Je suis née le mai 1971', 'Pas de souci.']);
  assert.deepEqual(lu(['Je suis née le 02 05 1971 pas loin d’ici.']), ['Je suis née le mai 1971 pas loin d’ici.']);
  // Un téléphone entier et annoncé reste un téléphone, même devant une unité franche.
  assert.deepEqual(lu(['Appelez-moi au 06 12 34 56 78 heures de bureau.']), ['Appelez-moi au [TÉLÉPHONE 1] heures de bureau.']);
  // Ce qui compte vraiment reste lisible, même derrière un mot qui annonce d'habitude un numéro.
  for (const phrase of ['Je fais 10 000 12 000 pas par jour.', 'Le service fait 15 000 20 000 rendez-vous par an.', 'Les prises sont à 08 12 16 20 22 h.']) assert.deepEqual(lu([phrase]), [phrase]);
  assert.deepEqual(lu(['Mon numéro c’est le 06 12 34 56, appelez plutôt vers 14 h.']), ['Mon numéro c’est le [TÉLÉPHONE 1], appelez plutôt vers 14 h.']);
  for (const phrase of ['Les prises sont à 08 12 16 20 24 heures.', 'Les prises sont à 08 12 16 20 22 heures.', 'La metformine existe en 500 850 1000 milligrammes.',
    'Je fais 10 000 pas par jour.', 'On était 12 personnes dans la salle.', 'Avec mon numéro de sécu je touche 1 250 euros par mois.', 'Le numéro de dossier donne droit à 1200 euros.',
    'Le matricule sert pour 3500 personnes.', 'Dans mon code postal il y a 15000 personnes.', 'Le pharmacien m’a dit au téléphone 500 850 1000 milligrammes.']) assert.deepEqual(lu([phrase]), [phrase]);
});

test('une adresse suivie d’une date ou d’un numéro, et une voie qui porte une date, sont masquées en entier', () => {
  const lu = texte => anonymiser(passages([texte])).segments[0].texte;
  assert.equal(lu('J’habite au 12 rue du 8 mai 1945 à côté de la mairie.'), 'J’habite au [ADRESSE 1] à côté de la mairie.');
  assert.equal(lu('Le cabinet est avenue du 11 novembre, au fond.'), 'Le cabinet est [ADRESSE 1], au fond.');
  assert.equal(lu('On se retrouve 5 place du 14 juillet.'), 'On se retrouve [ADRESSE 1].');
  assert.equal(lu('J’ai emménagé au 12 rue des Lilas le 3 mars 2020.'), 'J’ai emménagé au [ADRESSE 1] le mars 2020.');
  assert.equal(lu('J’habite au 12 rue Pasteur 06 12 34 56 78.'), 'J’habite au [ADRESSE 1] [TÉLÉPHONE 1].');
  assert.equal(lu('J’habite au 12 rue du huit mai 1945 près de la gare.'), 'J’habite au [ADRESSE 1] près de la gare.');
  assert.equal(lu('J’habite 12 chemin du 8 mai.'), 'J’habite [ADRESSE 1].');
  assert.equal(lu('Le musée est rue du 14 juillet 1789.'), 'Le musée est [ADRESSE 1].');
  // Le nombre qui précède la voie n'est pas toujours un numéro de voie : la date et le téléphone d'avant restent
  // traités comme tels.
  assert.equal(lu('Née le 3 mars 1960, rue du 8 mai 1945 à Brioude.'), 'Née le mars 1960, [ADRESSE 1] à [LIEU 1].');
  assert.equal(lu('Opérée le 03/05/2024, rue du 8 mai 1945.'), 'Opérée le mai 2024, [ADRESSE 1].');
  assert.equal(lu('Né le 02 05 71 rue du 8 mai 1945.'), 'Né le mai 1971 [ADRESSE 1].');
  assert.equal(lu('Vous pouvez me joindre au 06 12 34 56 78, rue du 8 mai 1945 à Brioude.'), 'Vous pouvez me joindre au [TÉLÉPHONE 1], [ADRESSE 1] à [LIEU 1].');
  assert.deepEqual(anonymiser(passages([['J’ai 45', 'a'], ['Place du 14 juillet ?', 'b']])).segments.map(segment => segment.texte), ['J’ai 45', '[ADRESSE 1] ?']);
  // La voie à date ne retire rien à un numéro dicté juste avant, quelle que soit la façon de le dire.
  assert.equal(lu('Vous pouvez me joindre au 06, 12, 34, 56, 78, rue du 8 mai 1945 à Brioude.'), 'Vous pouvez me joindre au [TÉLÉPHONE 1], [ADRESSE 1] à [LIEU 1].');
  assert.equal(lu('Mon numéro c’est le zéro six douze trente-quatre cinquante-six soixante-dix-huit, rue du 8 mai 1945.'), 'Mon numéro c’est le [TÉLÉPHONE 1], [ADRESSE 1].');
  assert.equal(lu('Je suis née le trois mars mille neuf cent soixante, rue du 8 mai 1945 à Brioude.'), 'Je suis née le mars mille neuf cent soixante, [ADRESSE 1] à [LIEU 1].');
  assert.equal(lu('Ma plaque c’est 4521 XK 59, rue du 8 mai 1945.'), 'Ma plaque c’est [NUMÉRO 1], [ADRESSE 1].');
  assert.equal(lu('Mon numéro c’est le 06 12 34 56 78 place du 14 juillet.'), 'Mon numéro c’est le [TÉLÉPHONE 1] [ADRESSE 1].');
  assert.equal(lu('Bâtiment 3 12 rue du 19 mars 1962.'), 'Bâtiment 3 [ADRESSE 1].');
  // Une date n'est pas une voie : « place », « rue », « square », « cours » sont aussi des noms communs.
  for (const [phrase, attendu] of [['Le cours du 8 mai a été annulé.', 'Le cours du mai a été annulé.'], ['J’ai 2 cours du 8 mai au 12 mai.', 'J’ai 2 cours du mai au mai.'],
    ['On peut mettre le rendez-vous à la place du 12 mai.', 'On peut mettre le rendez-vous à la place du mai.'], ['La mise en place du 1er janvier 2024 a été difficile.', 'La mise en place du janvier 2024 a été difficile.'],
    ['Il reste une place du 3 mars au 5 mars.', 'Il reste une place du mars au mars.'], ['Je suis à la rue du 3 janvier 2020 jusqu’à maintenant.', 'Je suis à la rue du janvier 2020 jusqu’à maintenant.'],
    ['Le square du 3 juin sera fermé.', 'Le square du juin sera fermé.'], ['Il n’y a plus de place du 14 juillet au 15 août.', 'Il n’y a plus de place du juillet au août.'],
    ['Il reste 1 place du 3 mars au 5 mars.', 'Il reste 1 place du mars au mars.'], ['On était dans la rue du 1er mai au 8 mai.', 'On était dans la rue du mai au mai.'],
    ['J’étais en résidence du 14 juillet au 15 août.', 'J’étais en résidence du juillet au août.']]) assert.equal(lu(phrase), attendu);
});

test('un courriel avec des lettres accentuées est masqué en entier', () => {
  const lu = texte => anonymiser(passages([texte])).segments[0].texte;
  assert.equal(lu('Écrivez à françois.lefèvre@orange.fr pour la suite.'), 'Écrivez à [COURRIEL 1] pour la suite.');
  assert.equal(lu('Mon mail c’est hélène.dupont@exemple.fr voilà.'), 'Mon mail c’est [COURRIEL 1] voilà.');
  assert.equal(lu('Le service : accueil@hôpital-nord.fr.'), 'Le service : [COURRIEL 1].');
  assert.equal(lu('Écrivez à helene@exemple.santé pour la suite.'), 'Écrivez à [COURRIEL 1] pour la suite.');
  assert.equal(lu('Écrivez à JEAN.DUPONT@EXEMPLE.FR, merci.'), 'Écrivez à [COURRIEL 1], merci.');
  // La phrase suivante, collée sans espace, n'est pas avalée.
  assert.equal(lu('Mon mail c’est jean.dupont@exemple.fr.Écrivez-moi vite.'), 'Mon mail c’est [COURRIEL 1].Écrivez-moi vite.');
  assert.equal(lu('Mon mail c’est jean@exemple.fr.Ensuite on verra.'), 'Mon mail c’est [COURRIEL 1].Ensuite on verra.');
});

test('le nom d’une voix écrit derrière une civilité est masqué dans le texte', () => {
  const lu = (noms, texte) => anonymiser(passages([texte]), { noms }).segments[0].texte;
  for (const nom of ['Madame Kowalczyk', 'Docteur Kowalczyk', 'Dr Kowalczyk', 'Kowalczyk']) assert.equal(lu([nom], 'Alors Kowalczyk m’a dit de venir. Kowalczyk, c’est moi.'), 'Alors [PERSONNE 1] m’a dit de venir. [PERSONNE 1], c’est moi.', nom);
  // Un rôle derrière une civilité reste un rôle, écrit avec ou sans majuscule.
  assert.equal(lu(['Docteur généraliste', 'Madame la directrice'], 'Le généraliste m’a renvoyée vers la directrice.'), 'Le généraliste m’a renvoyée vers la directrice.');
  for (const [nom, phrase] of [['Docteur Cardiologue', 'Elle est cardiologue à Lyon.'], ['Docteur Généraliste', 'Je suis généraliste depuis vingt ans.'], ['Docteur Traitant', 'Mon médecin traitant est parti.']]) assert.equal(lu([nom], phrase), phrase, nom);
  // Limite connue : derrière « Madame » ou « Docteur », un nom inconnu des listes et transcrit sans majuscule reste
  // lisible, pour ne pas masquer un rôle ; écrit seul ou derrière « Dr », il est masqué partout.
  assert.equal(lu(['Madame Kowalczyk'], 'Alors kowalczyk m’a dit de venir. Kowalczyk, c’est moi.'), 'Alors kowalczyk m’a dit de venir. [PERSONNE 1], c’est moi.');
  assert.equal(lu(['Dr Kowalczyk'], 'Alors kowalczyk m’a dit de venir. Kowalczyk, c’est moi.'), 'Alors [PERSONNE 1] m’a dit de venir. [PERSONNE 1], c’est moi.');
});

test('une transcription de deux heures se traite en moins de cinq secondes', () => {
  const phrases = BANCS.flatMap(banc => [...banc.GARDES, ...banc.FUITES.flatMap(cas => cas[2].map(item => Array.isArray(item) ? item[0] : item))]);
  const longue = []; while (longue.join(' ').split(' ').length < 25000) longue.push(...phrases);
  const depart = performance.now();
  anonymiser(passages(longue));
  assert.ok(performance.now() - depart < 5000);
});
