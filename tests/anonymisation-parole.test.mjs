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

// Le moteur du 23 décembre 2026 (celui de l'installeur déjà remis) masquait tout mot à majuscule au milieu d'une
// phrase et tout numéro de neuf chiffres. Ce qu'il masquait doit le rester : chaque cas ci-dessous était lisible
// après la réécriture, et a été trouvé en comparant les deux moteurs sur les mêmes phrases.
test('ce que masquait le moteur précédent reste masqué', () => {
  const lu = cas => anonymiser(passages(Array.isArray(cas) ? cas : [cas])).segments.map(segment => segment.texte).join(' ‖ ');
  // numéros : un mot d’unité derrière un numéro ne le rend pas lisible
  for (const [cas, attendu] of [
    ['Vous pouvez m’appeler au 06 12 34 56 78 heures de bureau.', 'Vous pouvez m’appeler au [TÉLÉPHONE 1] heures de bureau.'],
    ['Le 06 12 34 56 78 jour et nuit.', 'Le [TÉLÉPHONE 1] jour et nuit.'],
    ['Mon numéro c’est le 02 04 06 08 10 heures de bureau.', 'Mon numéro c’est le [TÉLÉPHONE 1] heures de bureau.'],
    ['Mon numéro c’est le 01 23 45 67 89 heures.', 'Mon numéro c’est le [TÉLÉPHONE 1] heures.'],
    ['C’est le 01 23 45 67 89 %.', 'C’est le [TÉLÉPHONE 1] %.'],
    ['Appelez le 6 12 34 56 78 heures de bureau.', 'Appelez le [NUMÉRO 1] heures de bureau.'],
    ['Mon numéro de sécu c’est le 1 85 05 78 006 084 36 fois vérifié.', 'Mon numéro de sécu c’est le [NUMÉRO 1] fois vérifié.'],
    ['Mon IBAN c’est FR76 3000 6000 0112 3456 7890 189 euros.', 'Mon IBAN c’est [NUMÉRO 1] euros.'],
    ['Mon numéro client 123 456 789 points de fidélité.', 'Mon numéro client [NUMÉRO 1] points de fidélité.'],
    ['Je répète, 47 21 93 05 68 31 question suivante.', 'Je répète, [NUMÉRO 1] question suivante.'],
    ['puis le 47 21 93 05 68 31 place de la mairie', 'puis le [NUMÉRO 1] place de la mairie'],
    ['Ma référence c’est 12 34 56 78 90 12 %.', 'Ma référence c’est [NUMÉRO 1] %.'],
  ]) assert.equal(lu(cas), attendu);
  // numéros : la clé du numéro de sécurité sociale n’avale pas ce qui suit
  for (const [cas, attendu] of [
    ['Mon numéro de sécu c’est le 1 85 05 78 006 084, 36 ans que je l’ai.', 'Mon numéro de sécu c’est le [NUMÉRO 1], 36 ans que je l’ai.'],
    [[['Mon numéro de sécu c’est le 1 85 05 78 006 084', 'a'], ['43 ans, c’est ça ?', 'b']], 'Mon numéro de sécu c’est le [NUMÉRO 1] ‖ 43 ans, c’est ça ?'],
    ['Sécu 1 85 05 78 006 084 12/03/1985.', 'Sécu [NUMÉRO 1] mars 1985.'],
    ['Sécu 1 85 05 78 006 084. 12 mars 1985.', 'Sécu [NUMÉRO 1]. mars 1985.'],
    ['Sécu 1 85 05 78 006 084. 12 rue des Lilas.', 'Sécu [NUMÉRO 1]. [ADRESSE 1].'],
    ['Goff 1234567890123 31.12.1999.', 'Goff [NUMÉRO 1] décembre 1999.'],
    ['Mon numéro c’est le 1 85 05 78 006 084 36/06 98 76 54 32', 'Mon numéro c’est le [NUMÉRO 1]/[TÉLÉPHONE 1]'],
    ['Mon numéro c’est le 1 85 05 78 006 084 36/ 2', 'Mon numéro c’est le [NUMÉRO 1]/ 2'],
    [[['Mon numéro c’est le 185057800608436', 'a'], ['Place de la mairie', 'b']], 'Mon numéro c’est le [NUMÉRO 1] ‖ Place de la mairie'],
    ['Place de la mairie je crois 1 85 05 78 006 084 12 34 56 78 90 12, date de naissance', 'Place de la mairie je crois [NUMÉRO 1] [NUMÉRO 2], date de naissance'],
    ['Mon numéro de sécu c’est le 1 85 05 78 006 084, 36.', 'Mon numéro de sécu c’est le [NUMÉRO 1].'],
  ]) assert.equal(lu(cas), attendu);
  // courriel : une extension écrite avec une majuscule, une phrase collée derrière
  for (const [cas, attendu] of [
    ['Mon mail c’est marie@exemple.Fr voilà.', 'Mon mail c’est [COURRIEL 1] voilà.'],
    ['Écrivez à jean.dupont@exemple.fr.Merci d’avance.', 'Écrivez à [COURRIEL 1].Merci d’avance.'],
    ['Écrivez à Jean.Dupont@Exemple.Com, merci.', 'Écrivez à [COURRIEL 1], merci.'],
  ]) assert.equal(lu(cas), attendu);
  // adresses : un numéro devant une voie en minuscules, une voie qui porte une date
  for (const [cas, attendu] of [
    ['J’habite 12 chemin des vignes.', 'J’habite [ADRESSE 1].'],
    ['J’habite au 3 place de la mairie.', 'J’habite au [ADRESSE 1].'],
    ['On est au 12 route de la gare.', 'On est au [ADRESSE 1].'],
    ['J’habite 12 rue du 8 mai 1945 au troisième étage.', 'J’habite [ADRESSE 1] au troisième étage.'],
    ['J’habite 12 cours du 11 novembre.', 'J’habite [ADRESSE 1].'],
    ['J’habite 9 chemin du Lavoir 3 bis avenue Pasteur.', 'J’habite [ADRESSE 1] [ADRESSE 2].'],
    [[['12 rue des lilas c’est noté', 'a'], ['9 chemin du Lavoir. personne', 'a']], '[ADRESSE 1] c’est noté ‖ [ADRESSE 2]. personne'],
  ]) assert.equal(lu(cas), attendu);
  // codes postaux : devant une ville à article ou en capitales, derrière « code postal »
  for (const [cas, attendu] of [
    ['J’habite à 76600 Le Havre.', 'J’habite à [CODE POSTAL 1] Le Havre.'],
    ['J’habite 43100 BRIOUDE.', 'J’habite [CODE POSTAL 1] BRIOUDE.'],
    [[['Mon code postal c’est 43100', 'a'], ['Brioude, voilà.', 'a']], 'Mon code postal c’est [CODE POSTAL 1] ‖ [NOM 1], voilà.'],
    ['Je suis de Brioude, 43100.', 'Je suis de [NOM 1], [CODE POSTAL 1].'],
  ]) assert.equal(lu(cas), attendu);
  // dates : derrière un numéro, et le mois d’abord
  for (const [cas, attendu] of [
    ['Mon numéro c’est le 06 12 34 56 78 et le 12 mars 1985 je suis née.', 'Mon numéro c’est le [TÉLÉPHONE 1] et le mars 1985 je suis née.'],
    ['Née le 03/25/1985 à Lyon.', 'Née le 1985 à Lyon.'],
    ['Écrivez à 1234567890123 12/03/1985 8 sur 10 ?', 'Écrivez à [NUMÉRO 1] mars 1985 8 sur 10 ?'],
  ]) assert.equal(lu(cas), attendu);
  // prénoms qui sont aussi des mots courants, dits seuls
  for (const [cas, attendu] of [
    ['Pierre, c’est ma fille.', '[PERSONNE 1], c’est ma fille.'],
    [[['Et votre fille, elle s’appelle comment ?', 'a'], ['Pierre.', 'b']], 'Et votre fille, elle s’appelle comment ? ‖ [PERSONNE 1].'],
    ['Rose et moi on y est allées.', '[PERSONNE 1] et moi on y est allées.'],
    ['Oui. Claire aussi.', 'Oui. [PERSONNE 1] aussi.'],
  ]) assert.equal(lu(cas), attendu);
  // noms : la réponse d’une autre voix, une présentation, une civilité l’emportent sur les lexiques
  for (const [cas, attendu] of [
    [[['Et votre médecin traitant c’est', 'a'], ['Kowalczyk, à Brioude.', 'b']], 'Et votre médecin traitant c’est ‖ [NOM 1], à [LIEU 1].'],
    [[['Et votre médecin traitant c’est', 'a'], ['Meunier, à côté de chez moi.', 'b']], 'Et votre médecin traitant c’est ‖ [NOM 1], à côté de chez moi.'],
    ['Je m’appelle Leclerc.', 'Je m’appelle [PERSONNE 1].'],
    ['Mon nom c’est Picard.', 'Mon nom c’est [PERSONNE 1].'],
    ['Alors Picard m’a dit de venir.', 'Alors [NOM 1] m’a dit de venir.'],
    ['J’ai vu Picard hier à la clinique.', 'J’ai vu [NOM 1] hier à la clinique.'],
    ['Il s’appelle Corse.', 'Il s’appelle [PERSONNE 1].'],
    ['Madame Corse est venue hier.', 'Madame [PERSONNE 1] est venue hier.'],
    ['C’est le docteur Mont Blanc qui me suit.', 'C’est le docteur [PERSONNE 1] qui me suit.'],
    ['Mon cousin Germain m’a aidée.', 'Mon cousin [PERSONNE 1] m’a aidée.'],
    ['Ma voisine Marie-Jeanne m’a aidée.', 'Ma voisine [PERSONNE 1] m’a aidée.'],
    ['Lefèvre-Martin, c’est mon médecin.', '[NOM 1], c’est mon médecin.'],
  ]) assert.equal(lu(cas), attendu);
  // trouvés par une relecture indépendante de la correction elle-même : prénom en tête de phrase devant un verbe
  // ordinaire, nom en réponse d'une autre voix, numéro étranger, numéro annoncé collé à une date, digicode derrière
  // l'adresse, civilité abrégée en minuscules, nom à apostrophe, deux adresses en minuscules, deux jours sans article
  for (const [cas, attendu] of [
    ['Mon fils s’en occupe. Pierre conduit maintenant. Pierre gère tout.', 'Mon fils s’en occupe. [PERSONNE 1] conduit maintenant. [PERSONNE 1] gère tout.'],
    [[['Et votre fils il fait quoi ?', 'a'], ['Pierre conduit encore. Marie non.', 'b']], 'Et votre fils il fait quoi ? ‖ [PERSONNE 1] conduit encore. [PERSONNE 2] non.'],
    [[['Elle est suivie par la kiné', 'a'], ['Kowalczyk', 'b'], ['Kowalczyk oui K-O-W-A-L-C-Z-Y-K', 'a']], 'Elle est suivie par la kiné ‖ [NOM 1] ‖ [NOM 1] oui [NOM 2]'],
    [[['Vous avez vu qui d’autre', 'a'], ['Fleury le cardiologue', 'b']], 'Vous avez vu qui d’autre ‖ [NOM 1] le cardiologue'],
    ['Et ma belle-fille en Espagne 612 34 56 78 mais elle décroche jamais.', 'Et ma belle-fille en Espagne [NUMÉRO 1] mais elle décroche jamais.'],
    ['Numéro de dossier 12 34 56 78 12 mars 2024 l’entrée', 'Numéro de dossier [NUMÉRO 1] mars 2024 l’entrée'],
    ['Alors c’est 12 rue des Lilas digicode 4512 interphone Kowalczyk.', 'Alors c’est [ADRESSE 1] interphone [NOM 1].'],
    ['Alors c’est 12 rue des Lilas 3e étage porte gauche code 4512B.', 'Alors c’est [ADRESSE 1].'],
    ['Alors j’ai rendez-vous avec mme Leclerc la semaine prochaine.', 'Alors j’ai rendez-vous avec mme [PERSONNE 1] la semaine prochaine.'],
    ['J’ai vu le dr Wilson et MME Leclerc.', 'J’ai vu le dr [PERSONNE 1] et MME [PERSONNE 2].'],
    ['J’habite 12 rue N’Diaye à Brioude.', 'J’habite [ADRESSE 1] à [LIEU 1].'],
    ['9 chemin du lavoir 3 bis avenue pasteur.', '[ADRESSE 1] [ADRESSE 2].'],
    ['j’ai été hospitalisée 3 au 9 mai 2022 à Henri Mondor', 'j’ai été hospitalisée mai 2022 à Henri Mondor'],
    ['C’était 12 ou 13 mars 2020.', 'C’était mars 2020.'],
    ['À Brioude, 43100.', 'À [LIEU 1], [CODE POSTAL 1].'],
    ['Brioude (43100).', 'Brioude ([CODE POSTAL 1]).'],
    ['Alors je vous donne tout : 552 100 554 00013 / 06 12 34 56 78.', 'Alors je vous donne tout : [NUMÉRO 1] / [TÉLÉPHONE 1].'],
    ['La carte 4970 1012 3456 7890 fois deux prélèvements', 'La carte [NUMÉRO 1] fois deux prélèvements'],
    ['Écrivez à marie.kowalczyk@gmail.com.Kowalczyk', 'Écrivez à [COURRIEL 1]'],
    ['Mon numéro c’est le 1 85 03 75 116 084/42.', 'Mon numéro c’est le [NUMÉRO 1].'],
    ['Ça fait 123 456 789 mg.', 'Ça fait [NUMÉRO 1] mg.'],
    ['Mon voisin Camille Claudel m’a emmenée.', 'Mon voisin [PERSONNE 1] m’a emmenée.'],
    ['Il s’appelle Wilson.', 'Il s’appelle [PERSONNE 1].'],
  ]) assert.equal(lu(cas), attendu);
});

test('les corrections de parité ne masquent pas la parole ordinaire', () => {
  const lu = texte => anonymiser(passages([texte])).segments[0].texte;
  for (const phrase of ['Ça s’appelle Parkinson.', 'Moi c’est Parkinson.', 'On l’appelle Corse.', 'C’est mon cousin germain.', 'Mai, juin, juillet : trois mois sans voir personne.',
    'Je fais la route 3 fois par semaine.', 'J’ai attendu 100 200 300 pas avant de m’asseoir.', 'Mes prises sont à 08 12 16 20 24 heures.',
    'Mon numéro de sécu je le connais pas, mes prises sont à 08 12 16 20 24 heures.', 'Ma tension c’est 120 80 130 85 140 90 mm.', 'Ça fait 123 456 789 euros.',
    'Le pharmacien m’a dit au téléphone 500 850 1000 milligrammes.', 'Le quai du 3 est fermé depuis mars.',
    // ce que la relecture de la correction a trouvé masqué à tort
    'Et là Google m’a dit que c’était grave.', 'En 2019 on a vu Paris avec les enfants.', 'Je viens de Lyon, 50000 étudiants là-bas.',
    'Le médicament pour le cœur il s’appelle Kardegic.', 'Moi c’est Lyon pour les consultations.', 'des bilans à 7 15 30 60 90 jours', 'saturation 92 94 95 93 96 %',
    'Les scores 8 12 10 15 11 points.', 'Référence normale 120 80 130 85 140 mm.', 'Rose ou bleu, peu importe la couleur de la boîte.',
    'Je suis suivie au centre Antoine Lacassagne.', 'D’accord. Parfait, merci beaucoup.']) assert.equal(lu(phrase), phrase);
  assert.equal(anonymiser(passages([['Vous diriez que la maladie c’est', 'a'], ['Fatigant', 'b']])).segments.map(segment => segment.texte).join(' ‖ '), 'Vous diriez que la maladie c’est ‖ Fatigant');
  // Une date dite sans année garde son mois, et rien d'autre n'est pris autour d'elle.
  for (const [phrase, attendu] of [
    ['J’ai pris la place du 8 mai.', 'J’ai pris la place du mai.'],
    ['Il m’en reste 10 et le 15 mars j’en reprends.', 'Il m’en reste 10 et le mars j’en reprends.'],
    ['On a gardé la place du 8 mai pour vous.', 'On a gardé la place du mai pour vous.'],
    ['J’habite cours du 11 novembre.', 'J’habite cours du novembre.'],
  ]) assert.equal(lu(phrase), attendu);
});

// Ce qui reste lisible alors que le moteur précédent le masquait, en le sachant : l'essai échoue si l'une de ces
// sorties change, pour que la liste reste vraie.
test('limites connues face au moteur précédent', () => {
  const lu = texte => anonymiser(passages([texte])).segments[0].texte;
  for (const [phrase, attendu] of [
    // dix chiffres d'un pas égal, que rien n'annonce, devant une vraie unité
    ['Le 05 10 15 20 25 minutes.', 'Le 05 10 15 20 25 minutes.'],
    // un nom de voie dont le second mot est transcrit sans majuscule
    ['J’habite 12 rue Jean jaurès.', 'J’habite [ADRESSE 1] jaurès.'],
    // des groupes inégaux que rien n'annonce, devant une vraie unité
    ['Je suis née le 47 21 93 05 68 31 1 250 euros.', 'Je suis née le 47 21 93 05 68 31 1 250 euros.'],
    // un mot des lexiques de santé au milieu d'une phrase, sans rien qui dise une personne
    ['J’ai vu Dafalgan hier à la clinique.', 'J’ai vu Dafalgan hier à la clinique.'],
    ['J’ai vu Wilson hier à la clinique.', 'J’ai vu Wilson hier à la clinique.'],
  ]) assert.equal(lu(phrase), attendu);
});

test('une transcription de deux heures se traite en moins de cinq secondes', () => {
  const phrases = BANCS.flatMap(banc => [...banc.GARDES, ...banc.FUITES.flatMap(cas => cas[2].map(item => Array.isArray(item) ? item[0] : item))]);
  const longue = []; while (longue.join(' ').split(' ').length < 25000) longue.push(...phrases);
  const depart = performance.now();
  anonymiser(passages(longue));
  assert.ok(performance.now() - depart < 5000);
});
