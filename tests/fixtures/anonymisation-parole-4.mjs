// Banc n° 4 : les défauts trouvés par la contre-lecture indépendante du 22 décembre 2026, en phrases inventées.
// Surtout du sur-masquage : des phrases ordinaires d'entretien qui ressortaient abîmées.

export const FUITES = [
  ['téléphone', 'tout en lettres, avec « sept »', ['Mon numéro c’est zéro six douze trente sept quarante cinq dix huit.'], ['douze trente', 'quarante cinq']],
  ['téléphone', 'coupé par une incise', ['C’est quoi votre numéro ? 06 12 34, excusez-moi je cherche mon carnet, 56 78.'], ['06 12 34', '56 78']],
  ['téléphone', 'coupé par une autre voix qui parle d’autre chose', [['Votre téléphone ?', 'a'], ['06 12 34', 'b'], ['Attendez je prends un stylo.', 'a'], ['56 78', 'b']], ['06 12 34', '56 78']],
  ['numéro', 'identifiant annoncé, nom et chiffres', ['Mon identifiant c’est kervella 2024.'], ['kervella', 'ker']],
  ['courriel', 'nom puis prénom avant l’arobase', ['L’adresse c’est kervella sandrine arobase orange point fr.'], ['kervella', 'sandrine']],
  ['nom', 'nom de voix qui est aussi un mot courant', ['Pierre, vous prenez quoi le matin ? Parce que j’ai eu une pierre au rein, moi.'], ['Pierre,'], { noms: ['Pierre', 'Enquêtrice'] }],
  ['nom', 'nom de voix de deux lettres', ['Jo, tu peux répéter ? Oui Jo.'], ['Jo'], { noms: ['Jo'] }],
  ['nom', 'nom de deux lettres repris seul', ['J’ai vu Madame Wu. Wu est très bien.'], ['Wu']],
  ['nom', 'accents décomposés', ['Je m’appelle Stéphane Lefèvre.'], ['phane', 'vre']],
  // Essai de rendu dans l'app du 23 décembre 2026.
  ['lieu', 'code postal devant une grande ville', ['J’habite au 12 rue des Lilas à Quimper, 29000 Quimper, depuis dix ans.'], ['29000', 'Lilas']],
  ['lieu', 'code postal repris plus loin', ['J’habite à 43100 Brioude. Dans le 43100 il n’y a plus de médecin.'], ['43100']],
  ['lieu', '« saint- » à trois éléments, en minuscules', ['j’ai grandi près de saint-jean-de-luz'], ['saint-jean-de-luz']]
];

export const GARDES = [
  // Un nombre rond devant un mot courant à majuscule n'est pas un code postal.
  'Il y a 20000 Français concernés.',
  'J’ai payé 15000 Euros.',
  // Le point après une civilité dite en entier finit la phrase.
  'Bonjour madame. Vous allez bien ?',
  'Oui docteur. Franchement, je ne sais pas. Mais franchement, ça va mieux.',
  'Merci docteur. Hépatite C, vous disiez ?',
  // « sept » est d'abord un nombre.
  'Ça a duré six sept ans avant le diagnostic.',
  'J’avais dix sept ans quand ça a commencé.',
  'Cette année le 10 12 15 patients sont venus au groupe.',
  'Poids de naissance 3 2 50 je crois.',
  // « à » derrière un verbe n'annonce pas toujours un lieu.
  'J’ai passé des années à chercher un diagnostic.',
  'J’ai été amené à consulter un neurologue.',
  'On m’a donné à manger par sonde.',
  'Elle est née à trente-deux semaines.',
  'Il y avait un devis à faire.',
  // Un mot qui annonce un numéro ne masque pas la phrase.
  'Le dossier 12 je crois que tu peux le retrouver dans le classeur bleu.',
  'Si je compte bien, 12, 15, 18, 20, 25 séances.',
  'Je me rappelle des glycémies à 1,20, 1,35, 1,10 et 0,95.',
  'Au décompte il restait 30, 28, 25, 22, 20 comprimés.',
  'J’ai eu ma carte en deux mille dix-neuf, deux mille vingt je crois.',
  // Des suites de chiffres ordinaires.
  'Ça a été compliqué en 2019 2020 2021, avec le confinement.',
  'Mes glycémies du matin : 1.20 1.35 1.10',
  'Ma tension c’était 12/8 13/9 14/8',
  'Je suis passée de 72 71 70 69 68 kilos en trois mois.',
  'La metformine existe en 500 850 1000 milligrammes.',
  'Les prises sont à 08 12 16 20 24 heures.',
  'Les dosages vont de 1, 10, 20, 50, 100, 200 milligrammes.',
  'J’ai un bac +5 2019 2020 en alternance.',
  'En 2019 CDD 12 mois, puis un CDI.',
  'Le loyer c’est 450 EUR 12 mois par an.',
  'Depuis COVID2020 je télétravaille.',
  'On me donne Uvedose 50000 UI tous les trois mois.',
  // Des lettres et des chiffres qui se suivent sans être une référence.
  'Je compte 1, 2, 3, 4. C’est bon.',
  'J’ai répondu aux questions 1, 2, 3, 4 et 5. À la fin j’étais fatiguée.',
  'Les hépatites A, B, C, D, E n’ont pas le même traitement.',
  'On nous a mis en groupes A, B, C, D. C’est le hasard qui décide.',
  'Il y a les stades 1, 2, 3 A, 3 B et après la dialyse.',
  // Voies qui n'en sont pas.
  'Au cours de l’IRM j’ai paniqué.',
  'Je suis en cours de Master à Lyon.',
  'La place de la HAS dans tout ça n’est pas claire.',
  'Il a cité Parkinson en exemple.',
  'À la place du Doliprane on m’a mis du Tramadol.',
  // Une présentation ne fait pas une personne d'un médicament ou d'une maladie.
  'J’ai un médicament qui s’appelle metformine, deux fois par jour.',
  'C’est une maladie, ça s’appelle Parkinson.',
  'Mon traitement s’appelle Ozempic.',
  'On l’appelle Crohn, la maladie de Crohn.',
  // Arobase, point, trois w : des mots aussi.
  'On l’écrit avec un arobase devant. Ensuite on valide.',
  'Rendez-vous @ 15h. Demain matin.',
  'Le deuxième point com, c’est la newsletter du service.',
  'Les trois w, point barre, on n’en parle plus.',
  // Régions, éponymes, sigles à chiffres, expressions.
  'Je viens des Pays de la Loire.',
  'On a déménagé en Provence-Alpes-Côte d’Azur.',
  'Elle est née en Côte d’Ivoire.',
  'C’est une règle de l’Union européenne.',
  'Je travaille en Seine-Saint-Denis.',
  'Mon HbA1c est à 7,2 % depuis janvier.',
  'C’était avant le SARS-CoV-2.',
  'Il a une maladie de Charcot-Marie-Tooth.',
  'On parle d’un syndrome de Gilles de la Tourette.',
  'Je me suis fait le tendon d’achille.',
  'C’est mon cousin germain qui m’a emmenée.',
  'Pour moi c’est un peu le saint-graal.',
  // Un mot seul en tête de phrase.
  'Lequel est le mieux remboursé ?',
  'Le kiné vient le mardi. Kiné vient aussi le jeudi, en fait.',
  'J’ai du stress. Stress fait monter la tension, on me l’a dit.',
  'Hépatite B, j’ai été vaccinée.',
  'Vitamine D tous les trois mois.',
  'Catégorie 2 depuis 2019. Catégorie B pour le permis.'
];

// Une phrase ordinaire qui suit un vrai élément masqué : ce qui est autour ne doit pas l'être.
// [nom, cas, ce qui doit rester lisible, options]
export const VOISINS = [
  ['pourcentage après un téléphone', ['Vous pouvez me joindre au 06 12 34 56 78. 15 % du temps je ne réponds pas.'], ['15 % du temps']],
  ['durée après un numéro de dossier', ['Numéro de dossier 4471. 3, 4 mois plus tard j’ai eu la réponse.'], ['3, 4 mois plus tard']],
  ['score après un téléphone', ['C’est le 06 12 34 56 78 ? 12/20 au score, pas plus.'], ['12/20 au score']],
  ['doses qui ressemblent au numéro', ['Mon numéro, 06 10 20 30 40. Pour les doses on a essayé 10, 20, 30, 40.'], ['essayé 10, 20, 30, 40']],
  ['prix qui ressemble au numéro', ['C’est le 06 12 50 33 21. La consultation m’a coûté 12,50.'], ['coûté 12,50']],
  ['années qui ressemblent au numéro', ['Le 06 20 21 44 55. Et le vaccin c’était en 20-21.'], ['en 20-21']],
  ['phrase après un numéro de dossier', ['Le numéro de dossier 4471 je crois que tu peux le retrouver dans le classeur bleu.'], ['je crois que tu peux le retrouver dans le classeur bleu']],
  ['phrase après un courriel dicté', ['C’est marie point dupont arobase orange point fr. Diabète de type 2 depuis 2010, donc.'], ['Diabète de type 2 depuis 2010']],
  ['première parole de l’autre voix', [['Je vous présente Sophie', 'a'], ['Diabète de type 1 depuis l’enfance, oui. Mais pas de diabète gestationnel.', 'b']], ['Diabète de type 1', 'pas de diabète gestationnel']],
  ['mot courant homonyme d’un nom', ['J’ai vu le docteur Jardin hier. Depuis je marche au jardin tous les matins, et je fais un peu de jardin.'], ['au jardin', 'peu de jardin']],
  ['libellés de voix descriptifs', ['J’ai 62 ans, je suis diabétique depuis trente ans, mon médecin généraliste me suit depuis dix ans.'], ['62 ans', 'diabétique depuis trente ans', 'médecin généraliste'], { noms: ['Femme 62 ans', 'Patiente diabétique', 'Médecin généraliste'] }],
  ['montant en fin de passage', [['Ça m’a coûté 15000', 'a'], ['Et après j’ai arrêté les séances.', 'a']], ['15000']],
  ['identifiant annoncé puis une année', ['Mon identifiant et en 2019 j’ai tout changé de mutuelle.'], ['en 2019 j’ai tout changé']]
];
