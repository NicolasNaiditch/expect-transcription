// Anonymisation automatique d'une transcription, réglage strict, sans relecture humaine.
// Pensée pour un texte qu'on va coller dans un assistant en ligne : elle masque large (un nom de
// marque ou d'établissement peut y passer) plutôt que de laisser un nom de personne.
//
// Le texte est de la parole transcrite : un numéro y est dicté par groupes, avec des virgules, des silences,
// parfois en toutes lettres ou fini par une autre voix ; un courriel y est épelé (« point », « arobase ») ;
// un nom revient sans majuscule. Tout se cherche donc sur le fil entier de la transcription, passages mis
// bout à bout, et non passage par passage. Trois temps :
//   1. les motifs : courriel, lien, téléphone, numéros (sécurité sociale, IBAN, plaque, dossier), nom épelé,
//      adresse, code postal, date ramenée à son mois ;
//   2. les noms : mots à majuscule, civilités, présentations, prénoms et noms courants (noms.js), noms donnés
//      aux voix ;
//   3. la reprise : chaque forme masquée l'est partout, y compris en minuscules pour une personne.
// Ne masque pas ce qui n'identifie personne : lexiques d'ExpectQuali (maladies éponymes, institutions, grands
// lieux, nationalités, formules d'adresse), copiés par scripts/importer_lexiques.py.
//
// Angles morts, déclarés un par un dans tests/anonymisation-parole.test.mjs : un lieu inconnu des lexiques en tout
// début de phrase ou écrit sans majuscule, un nom peu courant écrit sans majuscule, un nom déformé par la
// transcription, un sigle, un identifiant court sans mot qui l'annonce, un courriel expliqué plutôt que dicté ;
// et une personne se reconnaît aussi à ce qu'on dit d'elle. À l'inverse, un mot inconnu en tête de phrase devant
// un verbe (« Résultat est tombé ») est masqué s'il n'apparaît nulle part ailleurs sans majuscule.
import { lexiques } from './lexiques.js';
import { PRENOMS, PRENOMS_AMBIGUS, NOMS, MOTS_AMBIGUS } from './noms.js';
import { COURANTS, GRANDS_LIEUX, EXPRESSIONS } from './sante.js';

export const SUITE = '[…]';
export const LIBELLES = { personne: 'PERSONNE', lieu: 'LIEU', nom: 'NOM', courriel: 'COURRIEL', lien: 'LIEN', telephone: 'TÉLÉPHONE', numero: 'NUMÉRO', adresse: 'ADRESSE', code_postal: 'CODE POSTAL', date: 'DATE' };
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function plier(value) {
  return String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'\-]/g, ' ').replace(/\s+/g, ' ').trim();
}

const set = words => new Set(words.split(/\s+/).filter(Boolean));
// Mots qui ouvrent une phrase sans être des noms : une majuscule de début de phrase ne prouve rien.
const OUVERTURES = set(`le la les l un une des du de d et ou mais donc or ni car alors puis ensuite enfin aussi ainsi bon bah ben euh oui non si
  voila voici bonjour bonsoir merci salut bienvenue je j tu il elle on nous vous ils elles ce c cet cette ces ca cela ceci celui celle ceux celles
  moi toi lui eux leur leurs mon ma mes ton ta tes son sa ses notre nos votre vos qui que qu quoi quel quelle quels quelles quand comment pourquoi
  combien est en dans pour par sur sous avec sans chez vers entre depuis pendant avant apres comme parce puisque lorsque tout tous toute toutes
  rien personne chaque plusieurs certains certaines autre autres meme tres trop peu beaucoup plus moins deja encore toujours jamais aujourd
  hier demain maintenant ici premier premiere deuxieme troisieme dernier derniere excusez excuse pardon attendez regardez voyons ecoutez allez
  allons bien bref effectivement evidemment exactement ok okay hum hmm ah oh eh tiens voyez sinon pourtant cependant toutefois neanmoins voyons
  sachez notez retenez imaginons prenons disons reprenons passons commencons concernant selon grace face apres-midi matin soir chers cher chere
  a au aux y ne n pas se s me m te t hui lequel laquelle lesquels lesquelles duquel auquel`);
// Mots qui commencent une phrase devant un verbe sans être des noms propres : « Chacun fait… », « Là est… ».
const SANS_DETERMINANT = set(`souvent parfois longtemps bientot tard tot dehors dedans ailleurs partout autrefois desormais dorenavant soudain
  aussitot quelquefois la tel telle tels telles quelqu chacun chacune nul nulle aucun aucune quiconque autrui quelque quelques certain certaine
  nombreux nombreuses tant tellement autant assez pres loin vite mal mieux pire ensemble debout surtout notamment seul seule seuls seules
  tonton tata tatie pepe meme doc chef coach patron patronne maitresse monsieur madame docteur`);
// Lu comme un mot courant même avec une majuscule au milieu d'une phrase.
const COMMUNS = set(`internet web dieu covid sida vih noel paques ramadan toussaint master licence bac doctorat zoom teams meet google chatgpt
  whatsapp youtube facebook instagram linkedin microsoft apple android iphone wikipedia powerpoint word excel pdf euro euros lundi mardi mercredi
  jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre etat republique nord sud est
  ouest moyen age antiquite renaissance terre lune soleil tiktok snapchat insta twitter telegram signal messenger skype doctolib ameli gmail
  hotmail outlook yahoo amazon netflix uber leboncoin vinted pronote parcoursup vitale samu smur navigo bluetooth wifi`);
const CIVILITES = set('monsieur madame mademoiselle m mme mlle mr dr docteur docteure pr professeur professeure maitre me');
// Les formes abrégées ne valent civilité qu'écrites comme telles : « M. », « Dr », « Me », pas « m' » ni « me ».
const ABREGEES = /^(?:M|MM|Mme|Mmes|Mlle|Mr|Dr|Pr|Me)$/;
const PARTICULES = set('de du des la le van von ben bin el al di da del dos ter');
const LIEUX_AVANT = set('a au aux en dans vers depuis habite habitent vit vivent ne nee ville commune quartier region');
// Le nom donné à une voix est souvent un rôle : il ne se masque pas dans le texte.
const ROLES = set(`patient patiente medecin docteur docteure enqueteur enquetrice intervieweur intervieweuse chercheur chercheuse animateur
  animatrice participant participante infirmier infirmiere etudiant etudiante professeur professeure prof formateur formatrice aidant aidante
  parent parents pere mere fils fille micro ordinateur voix personne homme femme inconnu inconnue moi interviewe interviewee enquete enquetee
  repondant repondante usager usagere benevole soignant soignante psychologue kine pharmacien pharmacienne assistant assistante social sociale
  directeur directrice president presidente invite invitee journaliste temoin representant representante elu elue interlocuteur interlocutrice
  intervenant intervenante locuteur locutrice monsieur madame entretien reunion groupe equipe public salle`);
const NOMBRES = 'z[ée]ro|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|septante|octante|huitante|nonante|cents?|mille';
const MOTS_NOMBRES = set('zero un une deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt vingts trente quarante cinquante soixante cent cents mille');
const GARDES = new Set(Object.values(lexiques).flat());
// Les grandes villes restent lisibles, mais un code postal devant l'une d'elles reste un code postal.
const VILLES = new Set(lexiques.lieux_non_reidentifiants || []);

function garder(words) {
  const whole = plier(words.join(' '));
  if (GARDES.has(whole) || COMMUNS.has(whole) || GRANDS_LIEUX.has(whole)) return true;
  return words.every(word => { const folded = plier(word); return GARDES.has(folded) || COMMUNS.has(folded) || COURANTS.has(folded) || PARTICULES.has(folded); });
}

// ---------------------------------------------------------------------------------------------------------
// 1. Le fil : tous les passages bout à bout, et la place de chacun dans le fil.

function fil(segments) {
  let joined = '';
  const places = segments.map((segment, index) => {
    // Forme composée : un accent décomposé couperait le mot en deux.
    const text = String(segment?.texte ?? '').normalize('NFC');
    if (joined && !/\s$/.test(joined) && !/^\s/.test(text)) joined += ' ';
    const from = joined.length; joined += text;
    return { index, from, to: joined.length, voix: segment?.locuteur ?? null, text };
  });
  return { joined, places };
}

// ---------------------------------------------------------------------------------------------------------
// 2. Les motifs. Chaque règle : catégorie, expression, puis un juge facultatif qui refuse la prise (false),
// la rogne ou la requalifie ({ start, end, categorie, remplacement }).

const HORS = '(?<![\\p{L}\\d])', FIN = '(?![\\p{L}\\d])';
// Extensions écrites (« exemple.fr ») et extensions dictées derrière un arobase (« … point fr ») : la seconde liste
// est courte, « point de », « point ca » ou « point it » étant aussi des mots. Un lien dicté sans arobase n'accepte
// que fr, com, net et org : « un point info » n'est pas un site.
const EXTENSIONS = 'fr|com|net|org|eu|be|ch|io|info|edu|uk|lu|dz|tn|sn|bzh|paris|app|site|online|gouv\\.fr|co\\.uk|example|test';
const EXTENSIONS_DITES = 'fr|com|net|org|eu|be|ch|io|info';
const LIAISON = '(?:point|tiret(?:\\s+(?:du\\s+)?(?:bas|huit|8))?|underscore|trait\\s+d[’\']union)';
const LOCAL = `[\\p{L}\\d_%+-]+(?:\\.[\\p{L}\\d_%+-]+)*(?:\\s+${LIAISON}\\s+[\\p{L}\\d_%+-]+)*(?:\\s+\\d{1,4})?`;
const DOMAINE = `[\\p{L}\\d-]+(?:(?:\\s?\\.\\s?|\\s+point\\s+)[\\p{L}\\d-]+)*?(?:\\s?\\.\\s?(?:${EXTENSIONS})|\\s+point\\s+(?:${EXTENSIONS_DITES}))`;
// Ce qu'on dit en cherchant un numéro : « 06 39, euh, 98 07, attendez… ».
const HESITATION = '(?:\\s{0,3},?\\s{0,3}(?:euh|heu|hum|ben|bah|attendez|pardon|alors|donc|puis|oui|voilà)\\s{0,3},?\\s{0,3})';
const ATOME = `(?:(?:${NOMBRES})(?:-(?:et-)?(?:${NOMBRES}))*|\\d{1,4})`;
const JOUR = `\\d{1,2}(?:er)?|premier|dix[- ](?:sept|huit|neuf)|vingt(?:[- ](?:et[- ]un|deux|trois|quatre|cinq|six|sept|huit|neuf))?|trente(?:[- ]et[- ]un)?|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize`;
// Mois écrits en entier ou abrégés (« 9 janv. 2024 »).
const MOIS_DITS = `${MOIS.join('|')}|janv\\.?|f[ée]vr?\\.?|avr\\.?|juil\\.?|sept\\.?|oct\\.?|nov\\.?|d[ée]c\\.?`;
const moisEntier = value => MOIS.find(mois => plier(mois).startsWith(plier(value.replace('.', '')))) || value.toLowerCase();
const ANNEE = `(?:19|20)\\d{2}|mille[- ]neuf[- ]cents?(?:[- ](?:et[- ])?(?:${NOMBRES}))*|deux[- ]mille(?:[- ](?:et[- ])?(?:${NOMBRES}))*`;
const VOIES = 'rue|avenue|boulevard|bd|chemin|route|impasse|all[ée]e|place|cours|quai|faubourg|square|résidence|lotissement|cité';
// Le numéro d'une adresse dit en lettres : « au douze rue… ». Sans « un » ni « une », qui sont d'abord des articles.
const NUMEROS_DE_VOIE = NOMBRES.replace('|un|une|', '|');
// Ce qui annonce un numéro : il autorise à masquer une suite dictée avec des virgules ou en toutes lettres.
const ANNONCE = /(?<![\p{L}])(?:num[ée]ros?|n°|t[ée]l[ée]phone|portable|joindre|r?appel(?:er|ez)|s[ée]cu\w*|iban|rib|matricule|identifiant|siret|siren|adh[ée]rent\w*|allocataire|immatricul\w*|passeport)(?![\p{L}])[^.!]{0,60}$/iu;
// Ce que des chiffres comptent : derrière « 12 séances », « 30 mg » ou « 15 % », ils ne sont pas un numéro.
const UNITE = /^\s?(?:%|€|\/\s?\d|(?:ans?|mois|jours?|semaines?|heures?|h|minutes?|min|secondes?|mg|mcg|milligrammes?|microgrammes?|grammes?|g|kg|kilos?|ml|cl|litres?|cm|mm|mètres?|km|euros?|centimes?|fois|comprimés?|gélules?|cachets?|doses?|gouttes?|bouffées?|séances?|personnes?|patients?|patientes?|points?|degrés?|unités?|ui|pour\s?cents?|rendez-vous|consultations?|visites?|enfants?|lits?|places?|pages?|questions?|kilomètres?|calories?|pas)(?![\p{L}]))/iu;
// Parmi elles, des mots de tous les jours : derrière un numéro, « pas » nie et « personne » ne compte rien.
const UNITE_FAIBLE = /^\s?(?:pas|personne|rendez-vous)(?![\p{L}])/iu;
// Des nombres écrits avec leurs milliers : « 10 000 12 000 pas », « 15 000 20 000 rendez-vous ».
const MILLIERS = /^\d{1,3}[\s.]\d{3}(?:\s+\d{1,3}[\s.]\d{3})*$/;
// Ce qui suit des chiffres les compte-t-il ? Jamais d'une voix à l'autre (« le 06 12 34 56 78 » ‖ « Pas de
// problème ») : `voix` donne les positions où une autre voix prend la parole.
const unite = (joined, end, voix) => UNITE.test(joined.slice(end, end + 20)) && !(voix || []).some(from => from >= end && from <= end + 2);
const uniteFranche = (joined, end, voix) => unite(joined, end, voix) && !UNITE_FAIBLE.test(joined.slice(end, end + 20));
const avant = (joined, at, reach = 90) => joined.slice(Math.max(0, at - reach), at);
const annee = value => value.length === 2 ? (Number(value) <= 30 ? '20' : '19') + value : value;

// Ce qui se dit entre deux morceaux d'un numéro qu'on dicte : une hésitation, une correction, l'accord de l'autre.
const MOTS_ENTRE = "euh|heu|hum|non|pardon|enfin|attendez|oui|ouais|ok|d[’']accord|je note|c[’']est noté|c[’']est ça|très bien|voilà|alors|moins vite|et après|après|ensuite|et puis|puis|et|deux fois|trois fois|je répète|je reprends";
const ENTRE_DEUX = new RegExp(`^[\\s,.…?!]*(?:(?:${MOTS_ENTRE})(?![\\p{L}])[\\s,.…?!]*){0,4}`, 'iu');
// Ce qui ouvre une phrase ou un passage, entre-deux compris : « 24 61, c'est noté », « Oui. 58 62 ».
const EN_TETE = new RegExp(`(?:^|[.?!…:])[\\s,]*(?:(?:${MOTS_ENTRE})(?![\\p{L}])[\\s,.…?!]*){0,4}$`, 'iu');
const CORRECTION = /(?<![\p{L}])(?:non|pardon|enfin|je répète|je reprends)(?![\p{L}])/i;
// La suite d'un numéro, à partir de `end` : d'autres chiffres, que rien d'autre qu'un entre-deux ne sépare du
// début et qui ne comptent rien (« 43 ans », « 12 personnes » ne sont pas une suite). Un numéro complet ne se
// prolonge que derrière une correction (« non, pardon, 43 »).
function suiteDictee(joined, end, complet, voix) {
  const reste = joined.slice(end, end + 160), entre = ENTRE_DEUX.exec(reste)[0];
  if (complet && !CORRECTION.test(entre)) return null;
  const chiffres = /^\d{1,4}(?:[\s.\-]{1,2}\d{1,4}|,\s?\d{2,4})*(?:\s[A-Z](?![\p{L}]))?/u.exec(reste.slice(entre.length));
  if (!chiffres) return null;
  const fin = end + entre.length + chiffres[0].length;
  if (uniteFranche(joined, fin, voix)) return null;
  const apres = joined.slice(fin, fin + 60).replace(/^[\s,.…?!]+/, '');
  // Un mot collé derrière les chiffres les compte (« 58 62 personnes ») : pas s'il est dit par une autre voix.
  const autreVoix = (voix || []).some(from => from >= fin && from <= fin + 2);
  if (!autreVoix && /^\p{L}/u.test(apres) && !/[^\s,.…?!]/.test(ENTRE_DEUX.exec(apres)[0]) && !/^[\s]*[,.…?!]/.test(joined.slice(fin, fin + 3))) return null;
  return { end: fin, chiffres: chiffres[0].replace(/\D/g, '').length };
}
const chiffresDe = value => value.replace(/\D/g, '').length;

// Un courriel dicté : on part de l'arobase. À droite, le domaine (« exemple point fr ») ; à gauche, ce qui précède
// tant que cela se tient : mots liés par « point », « tiret », « tiret du 6 », lettres épelées, chiffres.
const DOMAINE_DICTE = new RegExp(`^[\\p{L}\\d-]+(?:(?:\\.|\\s\\.\\s|,?\\s{0,2}point,?\\s+|\\s+tiret\\s+)[\\p{L}\\d-]+){0,5}?(?:\\.|\\s\\.\\s|,?\\s{0,2}point,?\\s+)(?:${EXTENSIONS})(?![\\p{L}\\d])`, 'iu');
const PAS_UNE_ADRESSE = set('mail email courriel adresse adresses electronique suivante suivant ecrire ecrivez ecris envoyer envoyez envoie contact contacter notez note mettez mets tapez tape arobase');
function courrielDicte(match, joined) {
  const droite = joined.slice(match.index + match[0].length), saut = /^[\s,]*(?:(?:euh|heu|hum)[\s,]*)?/i.exec(droite)[0];
  // Le domaine finit par une extension connue ; un point écrit ne le prolonge que collé à ce qui suit.
  const domaine = DOMAINE_DICTE.exec(droite.slice(saut.length));
  if (!domaine) return false;
  const debut = Math.max(0, match.index - 160), gauche = joined.slice(debut, match.index);
  const mots = [...gauche.matchAll(/[\p{L}\d_%+-]+(?:\.[\p{L}\d_%+-]+)*|[,.?!:;]/gu)];
  const lien = word => /^(?:point|tiret|underscore)$/i.test(word), lettre = word => /^[\p{L}\d]$/u.test(word), mot = word => /^[\p{L}\d_%+.-]+$/u.test(word);
  let at = mots.length - 1;
  while (at >= 0 && mots[at][0] === ',') at -= 1;
  if (at < 0 || !mot(mots[at][0]) || lien(mots[at][0])) return false;
  let premier = at;
  for (;;) {
    const ici = mots[premier][0], avant1 = mots[premier - 1]?.[0], avant2 = mots[premier - 2]?.[0], avant3 = mots[premier - 3]?.[0], avant4 = mots[premier - 4]?.[0];
    // « marie tiret lefevre », « jean point dupont »
    if (avant1 && lien(avant1) && avant2 && mot(avant2) && !lien(avant2)) { premier -= 2; continue; }
    // « s tiret du 6 morvan », « prenom tiret du bas nom »
    if (avant1 && /^(?:6|8|six|huit|bas)$/i.test(avant1) && /^du$/i.test(avant2 || '') && /^tiret$/i.test(avant3 || '') && avant4 && mot(avant4)) { premier -= 4; continue; }
    // « lefevre 75 arobase » : des chiffres collés au nom
    if (/^\d+$/.test(ici) && avant1 && mot(avant1) && !lien(avant1) && premier === at) { premier -= 1; continue; }
    // « y, o, u, s, s, e, f, point, h, a, d, d, a, d » : épelé, virgules comprises
    if (lettre(ici) || lien(ici)) {
      let k = premier - 1;
      while (k >= 0 && mots[k][0] === ',') k -= 1;
      if (k >= 0 && (lettre(mots[k][0]) || lien(mots[k][0]))) { premier = k; continue; }
    }
    break;
  }
  // « kervella sandrine arobase… » : le nom dit avant le prénom fait partie de l'adresse.
  for (let extra = 0; extra < 2 && premier > 0; extra += 1) {
    const word = mots[premier - 1][0], folded = plier(word);
    if (!/^\p{Ll}[\p{L}-]{2,}$/u.test(word) || OUVERTURES.has(folded) || PAS_UNE_ADRESSE.has(folded) || lien(word)) break;
    premier -= 1;
  }
  return { start: debut + mots[premier].index, end: match.index + match[0].length + saut.length + domaine[0].length };
}

// « 0 5 10 15 20 25 », « 10 20 30 40 » : des nombres qui montent ou descendent d'un pas égal sont une échelle.
function progression(groupes) {
  if (groupes.length < 4) return false;
  const pas = Number(groupes[1]) - Number(groupes[0]);
  return pas !== 0 && groupes.every((groupe, index) => !index || Number(groupe) - Number(groupes[index - 1]) === pas);
}

// Une suite de groupes de chiffres séparés par des espaces, des points, des tirets, des virgules ou des points
// de suspension : « 06, 12, 34, 56, 78 ». Neuf chiffres au moins ; avec des virgules, il faut que la suite
// commence comme un téléphone ou qu'un mot l'annonce, pour ne pas prendre une énumération (« 12, 15, 18… »).
function suiteDeChiffres(match, joined, debuts, voix) {
  const groupes = match[0].match(/\d+/g), total = groupes.join('').length;
  if (groupes.every(groupe => /^(?:19|20)\d{2}$/.test(groupe))) return false;
  // « 1.20 1.35 1.10 », « 12/8 13/9 14/8 » : des décimales, des fractions.
  if (/^\d{1,2}[.,\/]\d{1,2}(?:\s\d{1,2}[.,\/]\d{1,2})+$/.test(match[0])) return false;
  const telephone = /^0[1-9]$/.test(groupes[0]) || (groupes[0] === '0' && /^[1-9]$/.test(groupes[1] || ''));
  const annonce = ANNONCE.test(avant(joined, match.index));
  if (progression(groupes) && !annonce) return false;
  if (total >= 9 && (telephone || annonce || (total >= 10 && !/[,\p{L}]/u.test(match[0])))) return { categorie: telephone && total === 10 ? 'telephone' : 'numero' };
  if (total >= 6 && telephone && annonce) return { categorie: 'telephone' };
  // « Alors le 01 99 00 » … « 58 62 » : un début de téléphone dont la suite vient après un entre-deux.
  if (total >= 6 && telephone) {
    let fin = match.index + match[0].length, somme = total;
    for (let suite = suiteDictee(joined, fin, somme >= 10, voix); suite; suite = suiteDictee(joined, fin, somme >= 10, voix)) { fin = suite.end; somme += suite.chiffres; }
    if (somme >= 9) return { categorie: 'telephone' };
  }
  return false;
}

// Un numéro long écrit d'une traite ou par groupes : ni des années, ni des décimales, ni une suite courte que
// rien n'annonce (« 72 71 70 69 »).
function numeroLong(match, joined) {
  const groupes = match[0].match(/\d+/g);
  if (groupes.length > 1 && groupes.every(groupe => /^(?:19|20)\d{2}$/.test(groupe))) return false;
  if (/^\d{1,2}\.\d{1,2}(?:\s\d{1,2}\.\d{1,2})+$/.test(match[0])) return false;
  if (progression(groupes) && !ANNONCE.test(avant(joined, match.index))) return false;
  return groupes.length < 3 || /^0/.test(groupes[0]) || groupes.join('').length >= 10 || ANNONCE.test(avant(joined, match.index));
}

// Un identifiant court que son nom annonce : « numéro de dossier 4471 », « matricule AB 2291 ». L'annonce se lit
// sans égard à la casse, la valeur non : ses lettres sont des capitales.
function identifiantAnnonce(match, joined) {
  const from = match.index + match[0].length;
  const valeur = /^([^.?!\d]{0,35}?)(?<![\p{L}])((?:[A-Z]{1,5}[\s\-]?)?\d(?:[\s.\-/]?(?:\d[\dA-Z]*|[A-Z]+(?![\p{L}])))*)/u.exec(joined.slice(from, from + 80));
  if (!valeur || chiffresDe(valeur[2]) < 4) return false;
  if (/^(?:19|20)\d{2}$/.test(valeur[2]) && /(?<![\p{L}])(?:en|depuis|et|vers|de)\s+$/i.test(valeur[1])) return false;
  const start = from + valeur[1].length;
  return { start, end: start + valeur[2].length };
}

// Un numéro dit en toutes lettres, ou en lettres et en chiffres : « zéro six douze trente-quatre… ». Il se
// reconnaît à son début (« zéro », « plus trente-trois ») ou au mot qui l'annonce, et à sa longueur.
function suiteDeNombres(match, joined) {
  const atomes = [...match[0].matchAll(/\p{L}+|\d+/gu)].filter(atome => !/^(?:et|plus|euh|heu|hum|ben|bah|attendez|pardon|alors|donc|puis|oui|voilà)$/i.test(atome[0]));
  if (!atomes.some(atome => /\p{L}/u.test(atome[0]))) return false;
  const plus = /^plus\s/i.test(match[0]);
  const zero = atomes.findIndex(atome => /^z[ée]ro$/i.test(atome[0]) || /^0\d?$/.test(atome[0]));
  if (plus && atomes.length >= 6) return { categorie: 'telephone' };
  if (zero >= 0 && atomes.length - zero >= 6) return { start: match.index + atomes[zero].index, categorie: 'telephone' };
  if (atomes.length >= 6 && ANNONCE.test(avant(joined, match.index))) return { categorie: 'numero' };
  return false;
}

// La fin d'une adresse : les mots qui suivent le type de voie, jusqu'au premier mot qui n'en fait plus partie.
function adresse(match, joined) {
  // « 3 rue des lilas » est une adresse même sans majuscule ; « 2 cours de yoga », « 3 places de parking » non :
  // derrière un mot qui est aussi un nom commun, il faut un nom propre.
  const numero = Boolean(match[1]) && /^(?:rue|avenue|boulevard|bd|impasse|all[ée]e|av\.)$/i.test(match[2]), arrets = set('et ou mais donc depuis a au dans pour avec chez je j on il elle nous vous c ce ca qui que ou pres pas en est etait sont');
  const particules = set('de du des la le les l d saint sainte st ste');
  const mot = /\s+((?:[dl]['’])?[\p{L}\d][\p{L}\d'’\-]*)/yu;
  const propres = [];
  let at = match.index + match[0].length, end = at, capitale = false, minuscules = 0;
  for (let count = 0; count < 7; count += 1) {
    mot.lastIndex = at;
    const next = mot.exec(joined);
    if (!next) break;
    const word = next[1].replace(/^[dl]['’]/i, ''), folded = plier(next[1]);
    const majuscule = /^\p{Lu}/u.test(word) || /^\d/.test(word);
    if (!particules.has(folded) && !majuscule) {
      if (capitale || !numero || arrets.has(folded) || (minuscules += 1) > 3) break;
    }
    if (majuscule) { capitale = true; if (!/^\d/.test(word)) propres.push(word); }
    at = mot.lastIndex;
    if (!particules.has(folded)) end = at;
  }
  // Sans numéro, il faut un nom propre derrière la voie : « la rue principale », « le cours normal » restent.
  if (end === match.index + match[0].length || (!numero && !capitale)) return false;
  if (!match[1]) {
    // « au cours de l'IRM », « la place de la HAS », « il a cité Parkinson » : le nom propre est connu, ou la
    // tournure n'est pas celle d'une voie.
    const voie = match[2].toLowerCase(), devant = avant(joined, match.index, 14);
    if (propres.length && propres.some(word => garder([word]))) return false;
    if (voie === 'cours' && /(?<![\p{L}])(?:au|en)\s+$/i.test(devant)) return false;
    if (voie === 'place' && /(?<![\p{L}])[àa]\s+la\s+$/i.test(devant)) return false;
    if (voie === 'cité' && /(?<![\p{L}])(?:a|ai|as|ont|avez|avons|avait|avaient|été|est|sont)\s+$/i.test(devant)) return false;
  }
  return { end };
}

// Les dates que portent les rues, les places et les avenues.
const COMMEMORATIONS = /^(?:(?:1er|premier) mai|(?:8|huit) mai|(?:11|onze) novembre|(?:14|quatorze) juillet|(?:19|dix[- ]neuf) mars|(?:4|quatre) septembre|(?:18|dix[- ]huit) juin|(?:6|six) juin|(?:25|vingt[- ]cinq) aout)$/;
// Ce qui précède une date quand elle nomme une voie : « 12 rue du », « place du », « avenue ».
const VOIE_DEVANT = new RegExp(`(?:^|[^\\p{L}\\d])((?:\\d{1,4}|${NUMEROS_DE_VOIE})(?:\\s?(?:bis|ter))?,?\\s+)?((?:${VOIES})|av\\.)\\s+(?:du\\s+)?$`, 'iud');
const DATE_SEULE = new RegExp(`^(${JOUR})\\s+(${MOIS_DITS})(?:\\s+\\d{4})?$`, 'iu');

function date(match) {
  const jour = Number.parseInt(match[1], 10);
  if (Number.isFinite(jour) && (jour < 1 || jour > 31)) return false;
  // Un mois abrégé (« 9 janv. 2024 ») demande un jour en chiffres, et son point ou une année : « dix sept ans »,
  // « six sept ans » sont des nombres.
  const abrege = !MOIS.includes(match[2].toLowerCase());
  if (abrege && (!/^\d/.test(match[1]) || (!/\.$/.test(match[2]) && !match[3]))) return false;
  return { remplacement: match[3] ? `${moisEntier(match[2])} ${match[3].toLowerCase()}` : moisEntier(match[2]) };
}

function dateEnChiffres(match) {
  const jour = Number(match[1]), mois = Number(match[2]);
  if (jour < 1 || jour > 31 || mois < 1 || mois > 12) return false;
  // « 12/03/85 » est une date ; « 3-2-10 » peut être un score ou un décompte.
  if (match[3].length === 2 && !/^\d{1,2}\/\d{1,2}\//.test(match[0]) && !(match[1].length === 2 && match[2].length === 2)) return false;
  return { remplacement: `${MOIS[mois - 1]} ${annee(match[3])}` };
}

const MOTIFS = [
  // Lettres accentuées comprises : « hélène.lefèvre@… » se prend en entier, pas depuis son dernier accent.
  ['courriel', /(?<![\p{L}\d_.%+-])[\p{L}\d_.%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.(?:\p{Ll}{2,}|[A-Z]{2,})(?![\p{L}])/gu],
  ['courriel', /@|(?<![\p{L}])(?:arobase|arobas|arrobase|a\s+commercial)(?![\p{L}])/giu, courrielDicte],
  // « at » est aussi un mot : il ne vaut arobase qu'entre une adresse et un domaine en règle.
  ['courriel', new RegExp(`(?<![\\p{L}\\d_%+.-])${LOCAL}\\s{0,2},?\\s(?:at)\\s{0,2},?\\s{0,2}${DOMAINE}${FIN}`, 'giu')],
  ['lien', /\b(?:https?:\/\/|www\.)[^\s,;]+/gi],
  // L'extension s'écrit en minuscules : « terminé.De toute façon » n'est pas un site.
  ['lien', new RegExp(`(?<![\\p{L}\\d@.-])[\\p{L}\\d-]{3,}(?:\\.[\\p{L}\\d-]+)*\\.(?:${EXTENSIONS})${FIN}(?:\\/[^\\s,;]*)?`, 'gu')],
  ['lien', new RegExp(`${HORS}(?:[\\p{L}\\d-]+\\s+){1,2}point\\s+(?:fr|com|net|org)${FIN}`, 'giu'),
    // « un point com », « le point org » : derrière un article, « point » est un nom commun.
    match => !/(?:^|\s)(?:un|le|ce|du|au|des|les|ces|mon|notre|votre|leur|chaque|premier|dernier|petit|grand|deuxième|troisième|second|autre|prochain|seul|même|quel|bon|mauvais|vrai|gros)\s+point\s+\S+$/i.test(match[0])],
  ['lien', /(?<![\p{L}\d.])@[\p{L}\d_.]{3,}/gu],
  // Une adresse avec son chemin, quelle que soit l'extension : « forum.exemple/groupe-m1 ».
  ['lien', /(?<![\p{L}\d@.-])[\p{L}\d-]{3,}(?:\.[\p{L}\d-]+)*\.[a-z]{2,10}\/[^\s,;]+(?![\p{L}\d])/gu],
  // « trois w point maison tiret des tiret aidants point … » : un site dicté depuis son début.
  ['lien', /(?<![\p{L}\d])(?:trois\s*w|www|w\s+w\s+w)[\s,]{0,3}point\s+(?!barre)[\p{L}\d]+(?:\s+(?:tiret|point)\s+[\p{L}\d]+)*/giu],
  // Un identifiant : « diab_hauteloire », « lea_b#4821 ».
  ['lien', /(?<![\p{L}\d@.#_])(?:[\p{L}\d.]+(?:_[\p{L}\d.]+)+(?:#\d+)?|[\p{L}\d.]{3,}#\d{3,})(?![\p{L}\d])/gu],
  // « arobase mamie tiret du bas dialyse 62 » : un identifiant de réseau social dicté.
  ['lien', new RegExp(`${HORS}(?:arobase|arobas)\\s+[\\p{L}\\d_.]+(?:(?:\\s+${LIAISON}\\s+[\\p{L}\\d_.]+)+(?:\\s+\\d{1,4})?|\\s+\\d{1,4})${FIN}`, 'giu')],
  ['numero', /(?<![\p{L}\d])[A-Z]{2}\d{2}(?:\s?[0-9A-Z]{4}){2,7}(?:\s?[0-9A-Z]{1,3})?(?![\p{L}\d])/gu],
  // Numéro de sécurité sociale, départements corses compris (2A, 2B), dicté d'une traite ou par groupes.
  ['numero', /(?<![\p{L}\d])[12][\s.,\-]{0,2}\d{2}[\s.,\-]{0,2}(?:0[1-9]|1[0-2]|[2-9]\d)[\s.,\-]{0,2}(?:\d{2}|2[ABab])[\s.,\-]{0,2}\d{3}[\s.,\-]{0,2}\d{3}(?:[\s.,\-]{0,2}\d{2})?(?![\p{L}\d])/gu,
    // Dicté avec des virgules, il lui faut un mot qui l'annonce : « 1, 10, 20, 50, 100, 200 » est une énumération.
    (match, joined) => !/,/.test(match[0]) || ANNONCE.test(avant(joined, match.index))],
  ['numero', /(?<![\p{L}\d])[A-Z]{2}[-\s]\d{3}[-\s][A-Z]{2}(?![\p{L}\d])/gu],
  ['telephone', /(?:\+|\b00)\d{2,3}\s?\(0\)\s?\d(?:[\s.\-]?\d{2}){4}\b/g],
  ['telephone', /(?:\+33\s?|\b0)[1-9](?:[\s.\-]?\d{2}){4}\b/g],
  ['telephone', /\+\d{1,3}(?:[\s.\-]?\d{2,4}){2,5}\b/g, (match, joined) => !/bac\s?$/i.test(avant(joined, match.index, 5))],
  ['telephone', /\b\d{3}[\s.\-]\d{3}[\s.\-]\d{4}\b/g],
  ['date', new RegExp(`${HORS}(?:\\d{1,2}(?:er)?\\s+(?:au|et|ou|puis)\\s+(?:le\\s+)?)?(${JOUR})\\s+(?:du\\s+mois\\s+(?:de\\s+|d[’'])\\s*)?(${MOIS_DITS})(?:\\s+(${ANNEE}))?(?![\\p{L}\\d])`, 'giu'), date],
  // « né le 02 05 71 » : trois nombres derrière ce qui annonce une date.
  ['date', /(?<![\p{L}])(?:n[ée]e?s?\s+le|date\s+de\s+naissance[^.?!\d]{0,25}|dat[ée]e?s?\s+du|en\s+date\s+du)\s+(\d{1,2})[\s.\-/]+(\d{1,2})[\s.\-/]+((?:19|20)\d{2}|\d{2})(?![\p{L}\d])/giu,
    (match, joined, debuts, voix) => { const mois = Number(match[2]), tete = match[0].search(/\d/); return mois >= 1 && mois <= 12 && Number(match[1]) <= 31 && !uniteFranche(joined, match.index + match[0].length, voix) ? { start: match.index + tete, remplacement: `${MOIS[mois - 1]} ${annee(match[3])}` } : false; }],
  ['date', /(?<![\p{L}\d])((?:19|20)\d{2})[/.\-](\d{1,2})[/.\-](\d{1,2})(?![\p{L}\d])/gu,
    match => Number(match[2]) >= 1 && Number(match[2]) <= 12 && Number(match[3]) >= 1 && Number(match[3]) <= 31 ? { remplacement: `${MOIS[Number(match[2]) - 1]} ${match[1]}` } : false],
  ['date', /(?<![\p{L}\d])(?<!\d[/.\-])(\d{1,2})[/.\-](\d{1,2})[/.\-]((?:19|20)\d{2}|\d{2})(?![\p{L}\d])(?![/.\-]\d)/gu, dateEnChiffres],
  ['numero', /\b\d(?:[\s.\-]?\d){8,}\b/g, numeroLong],
  // Huit chiffres collés, ou des chiffres et des capitales collés : un identifiant (étudiant, INE, dossier).
  ['numero', /(?<![\p{L}\d])(?:\d{8,}|(?=[A-Z\d]*\d{5})(?=[A-Z\d]*[A-Z])(?!NCT\d)[A-Z\d]{7,})(?![\p{L}\d])/gu],
  // Plaque d'avant 2009 : « 4521 XK 59 ».
  ['numero', /(?<![\p{L}\d])\d{2,4}\s?([A-Z]{2,3})\s?\d{2}(?![\p{L}\d])/gu, match => !garder([match[1]]) && !/^(?:19|20)\d{2}/.test(match[0]) && !/^(?:MG|ML|KG|CM|MM|KM|UI|CP|GR|CL|DL|KCAL|BPM|EUR|MCG)$/.test(match[1])],
  ['numero', new RegExp(`${HORS}\\d{1,4}(?:(?:${HESITATION}|\\s?(?:\\.{2,3}|…|[.,\\-/])\\s?|\\s)\\d{1,4})+${FIN}`, 'giu'), suiteDeChiffres],
  ['telephone', new RegExp(`${HORS}(?:plus\\s+)?${ATOME}(?:(?:${HESITATION}|\\s*(?:,|\\.{2,3}|…)\\s*|\\s+(?:et\\s+)?|-)${ATOME})+${FIN}`, 'giu'), suiteDeNombres],
  // « mon identifiant c'est kervella 2024 », « mon pseudo, c'est lea.b » : un nom de compte.
  ['lien', /(?<![\p{L}])(?:identifiant|pseudo|login|nom\s+d['’]utilisateur),?\s+(?:c['’]est|est)\s+([\p{L}\d._-]*[\d._][\p{L}\d._-]*|\p{L}{3,}\s\d{2,6})(?![\p{L}\d])/giu,
    match => ({ start: match.index + match[0].length - match[1].length })],
  ['numero', /(?<![\p{L}])(?:(?:num[ée]ro|n°)\s+(?:de\s+|d['’])(?:dossier|patiente?|s[ée]cu\w*|adh[ée]rente?|cliente?|contrat|permis|passeport|s[ée]rie|compte|carte|allocataire|b[ée]n[ée]ficiaire)|matricule|identifiant|immatricul\w+)(?![\p{L}])/giu, identifiantAnnonce],
  // Un nom épelé : « K-O-W-A-L-S-K-I », « D U P O N T ».
  ['nom', /(?<![\p{L}\d])\p{Lu}(?![\p{L}'’])(?:(?:\s?-\s?|,\s?|\.(?!\s)|\s)\p{Lu}(?![\p{L}'’])){3,}/gu,
    (match, joined) => {
      // « A, B, C, D » dans l'ordre de l'alphabet est une énumération, pas un nom.
      const lettres = match[0].match(/\p{Lu}/gu);
      if (lettres.every((lettre, index) => !index || lettre > lettres[index - 1])) return false;
      return lettres.length >= 5 || /-/.test(match[0]) || /(?:écri\w*|épel\w*|orthograph\w*|nom|prénom)[^.?!]{0,30}$/i.test(avant(joined, match.index, 45));
    }],
  // Une plaque ou une référence dictée caractère par caractère : « B, N, 3, 1, 7, puis H, T ». Il faut un mot
  // qui l'annonce : « les stades 1, 2, 3 A, 3 B » n'en est pas une.
  ['numero', /(?<![\p{L}\d])(?:\p{Lu}|\d)(?![\p{L}\d'’])(?:(?:\s?-\s?|,\s?|\.(?!\s)|\s|\s{0,2},?\s{0,2}(?:puis|et)\s+)(?:\p{Lu}|\d)(?![\p{L}\d'’])){4,}/gu,
    (match, joined) => /\p{Lu}/u.test(match[0]) && /\d/.test(match[0]) && /(?:plaque|immatricul\w*|r[ée]f[ée]rence|num[ée]ro|code|matricule|identifiant|s[ée]rie|voiture|v[ée]hicule)[^.?!]{0,50}$/i.test(avant(joined, match.index, 70))],
  ['nom', /(?<![\p{L}\d\-])\p{L}(?:-\p{L}){3,}(?![\p{L}\d\-])/gu],
  ['adresse', new RegExp(`${HORS}(?:(\\d{1,4}|${NUMEROS_DE_VOIE})(?:\\s?(?:bis|ter))?,?\\s+)?((?:${VOIES})(?![\\p{L}])|av\\.)`, 'giu'), adresse],
  ['code_postal', /(?<![\p{L}\d])\d{5}(?![\p{L}\d])/gu,
    (match, joined, debuts) => {
      if (/code postal[^.?!]{0,25}$/i.test(avant(joined, match.index, 45))) return true;
      // Suivi d'un nom à majuscule dans le même passage : « 43100 Brioude », « 29000 Quimper ». Pas d'un sigle, d'un
      // début de phrase ni d'un mot courant (« 15000 Français »).
      const suite = /^(\s+)(\p{Lu}\p{Ll}[\p{L}-]*)/u.exec(joined.slice(match.index + 5, match.index + 40));
      if (!suite || OUVERTURES.has(plier(suite[2])) || (garder([suite[2]]) && !VILLES.has(plier(suite[2])))) return false;
      for (let at = match.index + 5; at <= match.index + 5 + suite[1].length; at += 1) if (debuts.has(at)) return false;
      return true;
    }]
];

// Les caractères déjà pris par un masque : une prise ne recouvre jamais une autre.
function occupation(length) {
  const pris = new Uint8Array(length);
  return {
    libre(start, end) { for (let at = start; at < end; at += 1) if (pris[at]) return false; return true; },
    prendre(start, end) { pris.fill(1, start, end); }
  };
}

function motifs(joined, places, { libre, prendre }) {
  const prises = [], debuts = new Set(places.map(place => place.from));
  const chiffre = categorie => categorie === 'telephone' || categorie === 'numero' || categorie === 'code_postal';
  const autresVoix = places.filter((place, index) => index && place.voix !== places[index - 1].voix).map(place => place.from);
  // Des chiffres suivis de ce qu'ils comptent ne sont pas un numéro : « 08 12 16 20 22 heures », « 1 250 euros ».
  // Deux exceptions. Un téléphone entier qu'un mot annonce reste un téléphone (« appelez-moi au 06 12 34 56 78
  // heures de bureau »). Et derrière un mot de tous les jours (« le 06 12 34 56 78 pas avant midi », « personne ne
  // répond »), les chiffres ne comptent que s'ils en ont la forme : un pas régulier, ou des milliers (« 10 000
  // 12 000 pas »).
  const compte = (start, end, categorie) => {
    const forme = joined.slice(start, end);
    if (!/\d$/.test(forme) || !unite(joined, end, autresVoix)) return false;
    const groupes = forme.match(/\d+/g) || [];
    if (UNITE_FAIBLE.test(joined.slice(end, end + 20))) return progression(groupes) || MILLIERS.test(forme);
    return !(categorie === 'telephone' && /^[0+]/.test(forme) && groupes.join('').length >= 10 && !progression(groupes) && ANNONCE.test(avant(joined, start)));
  };
  for (const [categorie, regex, juge] of MOTIFS) {
    for (const match of joined.matchAll(regex)) {
      const avis = juge ? juge(match, joined, debuts, autresVoix) : true;
      if (!avis) continue;
      let start = avis.start ?? match.index, end = avis.end ?? match.index + match[0].length;
      while (start < end && /[\s,]/.test(joined[start])) start += 1;
      while (end > start && /[\s,]/.test(joined[end - 1])) end -= 1;
      // Une adresse qui bute sur une prise déjà faite (une date, un téléphone) s'arrête devant elle, tant qu'il
      // lui reste un nom derrière le type de voie : « 12 rue des Lilas le [3 mars 2020] », « 12 rue Pasteur [06…] ».
      if (categorie === 'adresse' && start < end && !libre(start, end)) {
        let stop = start;
        while (stop < end && libre(stop, stop + 1)) stop += 1;
        const garde = joined.slice(start, stop).replace(/(?:[\s,]+(?:de|du|des|la|le|les|au|aux|à|et|l['’]|d['’]))*[\s,]*$/iu, '');
        if (start + garde.length <= match.index + match[0].length) continue;
        end = start + garde.length;
      }
      if (start >= end || !libre(start, end)) continue;
      if (chiffre(avis.categorie || categorie) && compte(start, end, avis.categorie || categorie)) continue;
      prendre(start, end);
      prises.push({ start, end, categorie: avis.categorie || categorie, forme: joined.slice(start, end), remplacement: avis.remplacement ?? null });
    }
  }
  // Une voie qui porte une date : « 12 rue du 8 mai 1945 », « place du onze novembre ». Elle se décide ici, une fois
  // les numéros et les dates pris : la date devient une adresse, étendue au type de voie et au numéro s'ils sont
  // libres, sans rien retirer à une autre prise (« née le 3 mars 1960, rue du 8 mai 1945 », « au 06 12 34 56 78,
  // rue du 8 mai 1945 »). Avec un numéro de voie, toute date fait une adresse ; sans numéro, il faut une date que
  // les voies portent, hors des tournures où « place » et « rue » sont des noms communs. Une période (« du 14
  // juillet au 15 août ») et « cours du 8 mai » restent des dates.
  for (const prise of prises) {
    const jour = prise.categorie === 'date' && DATE_SEULE.exec(prise.forme);
    if (!jour || /^\s+au\s/i.test(joined.slice(prise.end, prise.end + 5))) continue;
    const base = Math.max(0, prise.start - 60), devant = VOIE_DEVANT.exec(joined.slice(base, prise.start));
    if (!devant) continue;
    const type = plier(devant[2]).replace('.', ''), voie = base + devant.indices[2][0];
    if (type === 'cours' || !libre(voie, prise.start) || autresVoix.some(from => from > voie && from < prise.end)) continue;
    // Le nombre d'avant est un numéro de voie s'il est libre (pas la fin d'une date ou d'un numéro déjà pris), s'il
    // n'est pas une année (« en 2019 rue du… ») et s'il vient de la même voix (« J'ai 45 » ‖ « Place du… ? »).
    let start = voie;
    if (devant[1]) {
      const depuis = base + devant.indices[1][0];
      if (libre(depuis, voie) && !/^(?:19|20)\d{2}[\s,]*$/.test(devant[1]) && !autresVoix.some(from => from > depuis && from <= voie)) start = depuis;
    }
    if (start === voie) {
      if (!/^(?:rue|avenue|boulevard|bd|place|impasse|allee|square|quai|av)$/.test(type)) continue;
      if (!COMMEMORATIONS.test(plier(`${jour[1]} ${jour[2]}`).replace(/\s+/g, ' '))) continue;
      const tournure = avant(joined, voie, 14);
      if (type === 'place' && /(?<![\p{L}])(?:à la|en|une|de|ma|ta|sa|notre|votre|leur|cette|chaque)\s+$/iu.test(tournure)) continue;
      if (type === 'rue' && /(?<![\p{L}])à la\s+$/iu.test(tournure)) continue;
    }
    // L'année d'une date ancienne suit : « rue du 14 juillet 1789 ».
    const annee = /^\s+1[5-8]\d{2}(?![\p{L}\d])/.exec(joined.slice(prise.end, prise.end + 6));
    const end = annee && libre(prise.end, prise.end + annee[0].length) ? prise.end + annee[0].length : prise.end;
    prendre(start, prise.start); prendre(prise.end, end);
    Object.assign(prise, { start, end, categorie: 'adresse', forme: joined.slice(start, end), remplacement: null });
  }
  // Un numéro se prolonge : « [06 39 98 41], non pardon, 43, 27 10 ».
  const numeros = prises.filter(prise => prise.categorie === 'telephone' || prise.categorie === 'numero');
  const complet = prise => prise.categorie !== 'telephone' || chiffresDe(prise.forme) >= 10;
  for (const prise of numeros) {
    for (let suite = suiteDictee(joined, prise.end, complet(prise), autresVoix); suite && libre(prise.end, suite.end); suite = suiteDictee(joined, prise.end, complet(prise), autresVoix)) {
      prendre(prise.end, suite.end); prise.end = suite.end; prise.forme = joined.slice(prise.start, prise.end);
    }
  }
  const reprendre = (start, end, comme) => { prendre(start, end); prises.push({ start, end, categorie: comme.categorie, forme: joined.slice(start, end), remplacement: null, comme }); };
  // Un téléphone resté court, coupé par une incise (« 06 12 34, excusez-moi je cherche mon carnet, 56 78 90 ») :
  // les premiers chiffres qui suivent le finissent s'ils font dix chiffres avec lui, pas un de plus.
  for (const prise of numeros) {
    if (prise.categorie !== 'telephone' || chiffresDe(prise.forme) >= 10) continue;
    const suite = /\d{1,4}(?:[\s.,\-]{1,2}\d{1,4})*/.exec(joined.slice(prise.end, prise.end + 160));
    if (!suite || chiffresDe(prise.forme) + chiffresDe(suite[0]) !== 10) continue;
    const start = prise.end + suite.index, end = start + suite[0].length;
    if (libre(start, end) && !uniteFranche(joined, end, autresVoix)) reprendre(start, end, prise);
  }
  // Un morceau de numéro répété pour confirmation (« 24 61, c'est noté ») est masqué comme le numéro : deux
  // groupes au moins, quatre chiffres au moins, pris tels qu'ils se suivent dans le numéro. Il ouvre une phrase
  // ou un passage, peu après le numéro : « on a essayé 10, 20, 30, 40 » n'est pas une confirmation.
  const morceaux = new Map();
  for (const prise of numeros) {
    const groupes = prise.forme.match(/\d+/g) || [];
    if (groupes.length > 16) continue;
    for (let from = 0; from < groupes.length; from += 1) {
      for (let to = from + 2; to <= Math.min(groupes.length, from + 6); to += 1) {
        const cle = groupes.slice(from, to).join(' ');
        if (cle.replace(/ /g, '').length >= 4 && !morceaux.has(cle)) morceaux.set(cle, prise);
      }
    }
  }
  if (morceaux.size) {
    for (const match of joined.matchAll(/(?<![\p{L}\d])\d{1,4}(?:(?:\s|,\s|\.\s?)\d{1,4}){1,5}(?![\p{L}\d])/gu)) {
      const comme = morceaux.get(match[0].match(/\d+/g).join(' ')), start = match.index, end = start + match[0].length;
      if (!comme || start < comme.end || start - comme.end > 600 || !libre(start, end) || uniteFranche(joined, end, autresVoix)) continue;
      let depuis = Math.max(0, start - 70);
      for (let at = start; at > depuis; at -= 1) if (debuts.has(at)) { depuis = at; break; }
      if (!EN_TETE.test(joined.slice(depuis, start)) && depuis !== start) continue;
      reprendre(start, end, comme);
    }
  }
  // Un code postal masqué l'est partout : « Dans le 43100 il n'y a plus de médecin ».
  const codes = new Map(prises.filter(prise => prise.categorie === 'code_postal').map(prise => [prise.forme, prise]));
  if (codes.size) {
    for (const match of joined.matchAll(/(?<![\p{L}\d])\d{5}(?![\p{L}\d])/gu)) {
      const comme = codes.get(match[0]);
      if (comme && libre(match.index, match.index + 5)) reprendre(match.index, match.index + 5, comme);
    }
  }
  return prises;
}

// ---------------------------------------------------------------------------------------------------------
// 3. Les noms.

// L'élision est un mot à part : « d'Amiens » donne « d' » puis « Amiens ».
const MOT = /[dlnjcsmt]['’](?=\p{L})|qu['’](?=\p{L})|[\p{L}][\p{L}'’\-]*|\d+|\S/giu;
const FINS = new Set(['.', '?', '!', '…', ':', '«', '"', '“']);
const capitales = word => /^\p{Lu}{2,}$/u.test(word.replace(/[’'\-]/g, ''));
const majuscule = word => /^\p{Lu}/u.test(word) && !capitales(word);
const lettres = word => /^\p{L}[\p{L}'’\-]*$/u.test(word);
// Une présentation : le mot qui suit est un nom, à condition de porter une majuscule…
const INTRODUCTEURS = /(?:je m['’]appelle|(?:il|elle|qui|on|ils|elles)\s+(?:s['’]|l['’]|m['’])appell?\w*|s['’]appel\w+|moi c['’]est|(?:mon|son|leur|votre|ton) (?:pré)?nom(?:,? (?:c['’]est|est))?|du nom de|prénommée?s?|surnommée?s?|ça s['’]écrit)(?:\s*[?:])?\s+$/i;
// … ou même sans majuscule, pour les tournures qui n'annoncent rien d'autre qu'un nom.
const PRESENTATIONS = /(?:je m['’]appelle|(?:il|elle|qui) s['’]appell?(?:e|ait)|(?:mon|son) (?:pré)?nom(?:,? (?:c['’]est|est))|du nom de|prénommée?)\s+$/i;
// « saint-flour », en minuscules : presque toujours une commune. Les fêtes, vins et fromages restent.
const SAINTS_COMMUNS = set('bernard esprit pere siege emilion nectaire marcellin valentin sylvestre jean nicolas glinglin frusquin honore jacques nitouche trinite graal patrick yorre amour michel pierre felicien andre agur albray paulin joseph estephe julien');
const RESIDENCE = /(?<![\p{L}])(?:habit\w+|viv\w+|vis|vit|née?s?|grandi|résid\w+|domiciliée?s?|déménagé|installée?s?)\s+(?:à|a|sur|vers)\s+$/iu;
const PAS_UN_LIEU = set(`cote proximite domicile terme quelques peine peu pres nouveau present moins plus environ cause temps pied droite gauche
  plusieurs distance cheval velo mi partir travers moitie table terme temps ${[...MOTS_NOMBRES].join(' ')}`);
// Devant un nom en minuscules qui n'est dans aucune liste : « au jardin », « de jardin » sont des mots courants.
const LIAISONS = set('au aux de d du en');
// Les expressions à plusieurs mots qui restent lisibles, rangées par leur premier mot.
const PHRASES = new Map();
for (const phrase of [...GRANDS_LIEUX, ...EXPRESSIONS, ...[...GARDES].filter(entry => entry.includes(' '))]) { const tete = phrase.split(' ')[0]; PHRASES.set(tete, [...(PHRASES.get(tete) || []), phrase]); }
const VERBES = set(`a avait aura est etait sera dit disait pense pensait va allait vient venait fait faisait peut pouvait veut voulait doit devait
  sait savait travaille travaillait habite habitait arrive repond demande explique raconte propose suit suivait ont etaient disent`);
const COMPLEMENTS = set('m me t te l lui nous vous leur s se y en ne n');
const DETERMINANTS = set('le la les l un une des du mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs ce cet cette ces chaque quel quelle');

function noms(joined, places, prises, voix, { libre, prendre: occuper }) {
  const tokens = [...joined.matchAll(MOT)].map(match => ({ word: match[0], start: match.index, end: match.index + match[0].length }));
  // Le premier mot d'une autre voix ouvre une phrase, même sans ponctuation avant lui.
  const relais = new Set();
  places.forEach((place, index) => { if (index && place.voix !== places[index - 1].voix) relais.add(place.from); });
  let prochain = 0, dernier = -1;
  for (const token of tokens) {
    while (prochain < places.length - 1 && places[prochain].to <= token.start) prochain += 1;
    token.tete = prochain !== dernier;
    token.relais = token.tete && relais.has(places[prochain].from);
    dernier = prochain;
  }
  const plie = index => plier(tokens[index]?.word || '');
  // Plié, « là » se confond avec « la » : un déterminant se lit sur le mot tel qu'il est écrit.
  const determinant = index => DETERMINANTS.has(plie(index)) && !/^là$/i.test(tokens[index].word);
  const initiale = index => /^\p{Lu}$/u.test(tokens[index]?.word || '');
  const colle = index => /\d/.test(joined[tokens[index].end] || '') || /\d/.test(joined[tokens[index].start - 1] || '');
  const civilite = index => { const word = tokens[index]?.word || '', folded = plie(index); return CIVILITES.has(folded) && (folded.length > 4 || folded === 'maitre' || ABREGEES.test(word)); };
  // Les expressions gardées (« Pays de la Loire », « tendon d'Achille ») : leurs mots ne sont ni des noms ni des reprises.
  for (let index = 0; index < tokens.length; index += 1) {
    const candidates = PHRASES.get(plie(index).split(' ')[0]);
    if (!candidates) continue;
    let folded = '';
    for (let last = index; last < Math.min(tokens.length, index + 8); last += 1) {
      folded = `${folded} ${plie(last)}`.trim();
      if (candidates.includes(folded)) { for (let at = index; at <= last; at += 1) tokens[at].garde = true; break; }
      if (!candidates.some(phrase => phrase.startsWith(folded))) break;
    }
  }
  // Les mots écrits quelque part sans majuscule : en tête de phrase, leur majuscule ne prouve rien.
  const minuscules = new Set(tokens.filter(token => /^\p{Ll}/u.test(token.word)).map(token => plier(token.word)));
  // Le point d'une abréviation (« M. », « Dr. », « B. ») ne finit pas la phrase.
  const abreviation = index => tokens[index]?.word === '.' && index > 0 && tokens[index - 1].end === tokens[index].start
    && (ABREGEES.test(tokens[index - 1].word) || (initiale(index - 1) && tokens[index + 1] && majuscule(tokens[index + 1].word) && !OUVERTURES.has(plie(index + 1))));
  const precedent = index => abreviation(index - 1) ? index - 2 : index - 1;
  const ouverture = index => index === 0 || tokens[index].relais || (FINS.has(tokens[index - 1].word) && !abreviation(index - 1));
  const prendre = (first, last, categorie) => {
    const start = tokens[first].start, end = tokens[last].end;
    occuper(start, end);
    prises.push({ start, end, categorie, forme: joined.slice(start, end), remplacement: null });
  };
  // Un verbe conjugué juste derrière : en français, un nom commun demande un déterminant, pas un nom propre.
  const verbeApres = index => {
    let at = index;
    for (let hop = 0; hop < 2 && COMPLEMENTS.has(plie(at)); hop += 1) at += 1;
    return VERBES.has(plie(at)) && tokens[at].word.toLowerCase() !== 'à';
  };
  // Un prénom, simple ou composé (« Jean-Yves ») : dans un mot composé, chaque partie doit en être un, sinon
  // « Seine-Saint-Denis » ou « Charcot-Marie-Tooth » deviendraient des personnes.
  const prenom = word => { const parts = plier(word).split(' '); return parts.every(part => PRENOMS.has(part)) || (parts.length === 2 && PRENOMS.has(parts[0]) && /^\p{Lu}/u.test(word)); };
  const prenomSur = word => { const parts = plier(word).split(' '); return parts.every(part => PRENOMS.has(part)) && (parts.length > 1 || !PRENOMS_AMBIGUS.has(parts[0])); };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!libre(token.start, token.end) || token.garde) continue;
    // « HbA1c », « SARS-CoV-2 » : des lettres collées à des chiffres sont un sigle, pas un nom.
    if (colle(index)) continue;
    const debut = joined.slice(Math.max(0, token.start - 60), token.start);
    if (capitales(token.word) && token.word.length >= 2) {
      // « LE GUENNEC YANN » : plusieurs mots en capitales, dont un prénom ou un nom courant.
      let fin = index;
      while (tokens[fin + 1] && capitales(tokens[fin + 1].word) && tokens[fin + 1].start === tokens[fin].end + 1 && libre(tokens[fin + 1].start, tokens[fin + 1].end)) fin += 1;
      const suite = tokens.slice(index, fin + 1).map(item => item.word);
      if (fin > index && suite.some(word => plier(word).split(' ').every(part => (PRENOMS.has(part) && !PRENOMS_AMBIGUS.has(part)) || (NOMS.has(part) && !MOTS_AMBIGUS.has(part)))) && !suite.some(word => word.length >= 3 && garder([word]))) { prendre(index, fin, 'personne'); index = fin; continue; }
      if (token.word.length < 3) continue;
      // « Madame DUPONT », « je m'appelle MARTIN » : des capitales après un indice de personne.
      if (civilite(precedent(index)) || INTRODUCTEURS.test(debut)) prendre(index, index, 'personne');
      // « Ensuite KOWALSKI a repris » : des capitales devant un verbe, qui ne sont pas un sigle connu.
      else if (token.word.length >= 5 && !garder([token.word]) && (verbeApres(index + 1) || prenom(tokens[precedent(index)]?.word || ''))) prendre(index, index, 'nom');
      continue;
    }
    if (!majuscule(token.word)) {
      if (!lettres(token.word) || OUVERTURES.has(plie(index))) continue;
      const suivant = tokens[index + 1];
      // « je m'appelle marie lefebvre » : la présentation vaut majuscule, pour un ou deux mots.
      if (PRESENTATIONS.test(debut) && !garder([token.word])) {
        const deux = suivant && lettres(suivant.word) && suivant.start === token.end + 1 && !OUVERTURES.has(plie(index + 1)) && !garder([suivant.word]) && libre(suivant.start, suivant.end);
        prendre(index, deux ? index + 1 : index, 'personne'); index += deux ? 1 : 0;
      // « et là nathalie est arrivée » : un prénom courant, même sans majuscule.
      } else if (prenomSur(token.word) && !determinant(index - 1)) prendre(index, index, 'personne');
      else if (/^sainte?s?-\p{L}/u.test(token.word) && (plie(index).split(' ').length > 2 || !SAINTS_COMMUNS.has(plie(index).split(' ')[1]))) prendre(index, index, 'lieu');
      // « j'habite à vaujours » : le lieu de résidence, même sans majuscule.
      else if (token.word.length >= 4 && RESIDENCE.test(debut) && !plie(index).split(' ').some(part => PAS_UN_LIEU.has(part)) && !garder([token.word])) prendre(index, index, 'lieu');
      continue;
    }
    // Une suite de mots à majuscule, avec ses particules et ses initiales : « Jean de La Fontaine », « B. Lambert ».
    // Un mot en capitales n'y entre que derrière un prénom ou une civilité (« Jean DUPONT ») : sinon c'est un sigle.
    let last = index, indice = civilite(index) || prenom(token.word);
    for (let next = index + 1; next < tokens.length; next += 1) {
      // La suite s'arrête au passage suivant, à une expression gardée, et à une lettre seule qui n'est pas une initiale.
      if (tokens[next].tete || tokens[next].garde || (/^\p{L}/u.test(tokens[next].word) && colle(next))) break;
      const seule = initiale(next) && !(tokens[next + 1]?.word === '.' && tokens[next + 1].start === tokens[next].end);
      const suite = (majuscule(tokens[next].word) && !seule) || (indice && capitales(tokens[next].word) && tokens[next].word.length >= 3);
      if (suite && libre(tokens[next].start, tokens[next].end)) { last = next; indice = indice || prenom(tokens[next].word); continue; }
      if (abreviation(next) && tokens[next + 1] && majuscule(tokens[next + 1].word)) continue;
      if (PARTICULES.has(tokens[next].word.toLowerCase()) && tokens[next + 1] && majuscule(tokens[next + 1].word)) continue;
      break;
    }
    let first = index;
    const civilites = () => { let found = false; while (first <= last && (civilite(first) || tokens[first].word === '.')) { found = found || tokens[first].word !== '.'; first += 1; } return found; };
    // Formule d'adresse : « Madame Martin » garde « Madame », masque « Martin ».
    let titre = civilites();
    // En début de phrase, les mots d'ouverture (« Bonjour », « Le ») ne sont pas des noms.
    let enTete = ouverture(index) && !titre;
    while (enTete && first <= last && OUVERTURES.has(plie(first))) { first += 1; enTete = false; titre = civilites(); }
    if (first > last) { index = last; continue; }
    const words = tokens.slice(first, last + 1).map(item => item.word).filter(word => word !== '.');
    const unPrenom = words.some(prenom), intro = INTRODUCTEURS.test(joined.slice(Math.max(0, tokens[first].start - 60), tokens[first].start));
    const apresCivilite = civilite(precedent(first));
    // Un indice de personne (civilité, présentation, prénom) l'emporte sur les lexiques : « Madame Nancy »,
    // « Monsieur Pellegrin » sont des personnes, même si Nancy est une ville et Pellegrin un hôpital.
    // Une présentation ne fait pas une personne d'un mot des lexiques : « ça s'appelle Parkinson ».
    const personne = titre || unPrenom || apresCivilite || (intro && !garder(words));
    if (!personne && (garder(words) || words.every(word => OUVERTURES.has(plier(word))) || (words.length === 1 && words[0].length === 1))) { index = last; continue; }
    if (enTete && words.length === 1 && !intro && !apresCivilite) {
      // Un mot seul en tête de phrase : sa majuscule ne prouve rien. Il faut un prénom, un nom courant, ou un verbe
      // juste derrière un mot qui n'est ni un adverbe ni un infinitif.
      const folded = plier(words[0]), suiviDUnVerbe = verbeApres(last + 1);
      const connu = unPrenom ? (!PRENOMS_AMBIGUS.has(folded) || suiviDUnVerbe) : NOMS.has(folded) && !MOTS_AMBIGUS.has(folded);
      // Derrière deux-points, la majuscule n'est pas celle d'un début de phrase : « Mon médecin : Kervella ».
      const inconnu = !unPrenom && (suiviDUnVerbe || tokens[first - 1]?.word === ':') && !/(?:ment|er|ir|oir|re)$/.test(folded) && !folded.split(' ').some(part => SANS_DETERMINANT.has(part) || OUVERTURES.has(part)) && !garder(words) && !minuscules.has(folded);
      if (!connu && !(inconnu || (NOMS.has(folded) && suiviDUnVerbe))) { index = last; continue; }
    }
    const categorie = personne ? 'personne' : LIEUX_AVANT.has(plie(first - 1)) ? 'lieu' : 'nom';
    prendre(first, last, categorie);
    index = last;
  }

  // Un nom donné à une voix, s'il n'est pas un rôle (« Enquêtrice », « Le médecin ») ni une description (« Femme
  // 62 ans », « Patiente diabétique ») : masqué partout, quelle que soit la casse, puisque la personne qui transcrit
  // a dit que c'était un nom. S'il s'écrit aussi comme un mot courant (« une pierre »), ou s'il est très court,
  // seule sa forme à majuscule est masquée.
  const donnes = new Set(), donnesHaut = new Set();
  for (const nom of voix) {
    const parts = plier(nom ?? '').split(' ').filter(Boolean);
    if (!parts.length || /\d/.test(String(nom))) continue;
    const role = ROLES.has(parts[0]);
    // « Madame Kowalczyk » : derrière une civilité, un mot écrit avec une majuscule est un nom, même inconnu des
    // listes ; « Docteur généraliste », « Madame la directrice » restent des rôles. S'il se lit aussi sans majuscule
    // dans le texte (« Docteur Cardiologue », « elle est cardiologue »), seule sa forme à majuscule est masquée.
    const hauts = new Set(CIVILITES.has(parts[0]) ? String(nom).normalize('NFC').split(/[^\p{L}\d]+/u).slice(1).filter(word => /^\p{Lu}/u.test(word)).map(plier) : []);
    for (const word of parts) {
      if (word.length < 2 || ROLES.has(word) || OUVERTURES.has(word) || PARTICULES.has(word) || CIVILITES.has(word) || GARDES.has(word)) continue;
      if (role && !PRENOMS.has(word) && !NOMS.has(word) && !hauts.has(word)) continue;
      const parCivilite = role && hauts.has(word) && !PRENOMS.has(word) && !NOMS.has(word);
      const commun = word.length < 3 || tokens.some((token, index) => plie(index) === word && !/^\p{Lu}/u.test(token.word) && (parCivilite || determinant(index - 1)));
      (commun ? donnesHaut : donnes).add(word);
    }
  }
  // Les mots écrits sans majuscule derrière un déterminant ou « au », « de », « du », « en » : des mots courants.
  const communs = new Set();
  tokens.forEach((token, index) => { if (index && /^\p{Ll}/u.test(token.word) && (determinant(index - 1) || LIAISONS.has(plie(index - 1)))) communs.add(plie(index)); });
  return { tokens, donnes, donnesHaut, plie, determinant, verbe: verbeApres, communs };
}

// ---------------------------------------------------------------------------------------------------------

/**
 * Masque les segments d'une transcription. Rend, pour chaque segment, des morceaux de texte et de masques numérotés.
 * `noms` : les noms que la personne a donnés aux voix ; ils sont masqués dans le texte aussi.
 */
export function anonymiser(passages, options) {
  const segments = Array.isArray(passages) ? passages : [], voix = Array.isArray(options?.noms) ? options.noms : [];
  const numeros = new Map(), compteurs = {}, formes = new Map(), mots = new Map();
  const propre = categorie => ['personne', 'lieu', 'nom'].includes(categorie);
  // Un numéro redit se reconnaît à ses chiffres ou à ses mots, quelle que soit la ponctuation qui les sépare.
  const sansPonctuation = forme => { const mots = plier(forme).replace(/[^a-z0-9]+/g, ' ').trim(); return /[a-z]/.test(mots) ? mots : mots.replace(/ /g, ''); };
  const numero = (categorie, forme) => {
    const key = `${categorie}|${propre(categorie) ? plier(forme) : sansPonctuation(forme)}`;
    if (!numeros.has(key)) {
      // « Dupont » seul après « Marie Dupont » : même personne, même numéro.
      const linked = plier(forme).split(' ').length === 1 ? mots.get(plier(forme)) : null;
      if (linked && linked.categorie === categorie) numeros.set(key, linked.n);
      else { compteurs[categorie] = (compteurs[categorie] || 0) + 1; numeros.set(key, compteurs[categorie]); }
    }
    const n = numeros.get(key);
    if (propre(categorie)) {
      for (const word of plier(forme).split(' ')) {
        if (word.length >= 2 && !PARTICULES.has(word) && !CIVILITES.has(word) && !OUVERTURES.has(word) && !mots.has(word)) mots.set(word, { categorie, n });
      }
    }
    const label = `${categorie}|${n}`;
    if (!formes.has(label)) formes.set(label, { categorie, n, formes: new Set() });
    formes.get(label).formes.add(forme);
    return n;
  };

  const { joined, places } = fil(segments);
  const occupe = occupation(joined.length);
  const prises = motifs(joined, places, occupe);
  const { tokens, donnes, donnesHaut, plie, determinant, verbe, communs } = noms(joined, places, prises, voix, occupe);

  // Numérotation dans l'ordre du texte.
  prises.sort((a, b) => a.start - b.start);
  for (const prise of prises) {
    if (prise.remplacement !== null || prise.comme) continue;
    // Un mot seul déjà masqué garde sa catégorie : « DUPONT » après « Madame DUPONT » reste une personne.
    const known = propre(prise.categorie) && plier(prise.forme).split(' ').length === 1 ? mots.get(plier(prise.forme)) : null;
    if (known) prise.categorie = known.categorie;
    // Le nom donné à une voix est une personne, où qu'il ait été trouvé.
    else if (propre(prise.categorie) && plier(prise.forme).split(' ').every(part => donnes.has(part) || donnesHaut.has(part))) prise.categorie = 'personne';
    prise.n = numero(prise.categorie, prise.forme);
  }
  for (const prise of prises) if (prise.comme) { prise.n = prise.comme.n; formes.get(`${prise.categorie}|${prise.n}`)?.formes.add(prise.forme); }
  // La reprise : chaque forme masquée l'est partout, même en début de phrase. En minuscules aussi pour une
  // personne ou un nom des listes, sauf si le mot est aussi un mot courant (« petit », « rose ») ou suit un
  // déterminant (« le boucher »).
  const reprises = [];
  tokens.forEach((token, index) => {
    if (!/^\p{L}/u.test(token.word) || token.garde || !occupe.libre(token.start, token.end)) return;
    const folded = plier(token.word), parts = folded.split(' '), haut = /^\p{Lu}/u.test(token.word);
    let known = mots.get(folded) || (parts.length > 1 && parts.every(part => mots.has(part)) ? mots.get(parts[0]) : null);
    if (known && !haut) {
      const liste = parts.every(part => NOMS.has(part) || PRENOMS.has(part)), nomSur = known.categorie === 'personne' || liste;
      const courant = parts.some(part => part.length < 4 || MOTS_AMBIGUS.has(part) || PRENOMS_AMBIGUS.has(part) || OUVERTURES.has(part) || COMMUNS.has(part) || GARDES.has(part));
      // Un nom absent des listes (« Jardin ») ne se reprend pas en minuscules derrière « au », « de », « du », « en ».
      // Hors des listes, un nom qui s'emploie ailleurs comme un mot courant (« Jardin », puis « au jardin », « de
      // jardin ») ne se reprend en minuscules que derrière une civilité ou un prénom, ou devant un verbe.
      const indice = liste || !communs.has(folded) || CIVILITES.has(plie(index - 1)) || PRENOMS.has(plie(index - 1)) || (verbe(index + 1) && !LIAISONS.has(plie(index - 1)));
      if (!nomSur || courant || determinant(index - 1) || !indice) known = null;
    }
    if (known) reprises.push({ start: token.start, end: token.end, categorie: known.categorie, forme: token.word, n: known.n, remplacement: null });
    else if (parts.every(part => donnes.has(part) || (haut && donnesHaut.has(part))) && (haut || !determinant(index - 1))) reprises.push({ start: token.start, end: token.end, categorie: 'personne', forme: token.word, remplacement: null });
  });
  for (const reprise of reprises) {
    reprise.n ??= numero('personne', reprise.forme);
    formes.get(`${reprise.categorie}|${reprise.n}`)?.formes.add(reprise.forme);
    prises.push(reprise);
  }
  prises.sort((a, b) => a.start - b.start);
  // Les repères se suivent dans l'ordre où on les lit : [PERSONNE 1] est la première personne du texte.
  const ordre = new Map(), rangs = {};
  for (const prise of prises) {
    if (prise.remplacement !== null) continue;
    const key = `${prise.categorie}|${prise.n}`;
    if (!ordre.has(key)) { rangs[prise.categorie] = (rangs[prise.categorie] || 0) + 1; ordre.set(key, rangs[prise.categorie]); }
  }
  for (const prise of prises) if (prise.remplacement === null) prise.rang = ordre.get(`${prise.categorie}|${prise.n}`);

  // Chaque prise revient à ses passages par position : le premier morceau porte le repère, les suivants
  // disparaissent avec lui (un numéro fini au passage suivant est masqué sans second repère). Quand la suite
  // ouvre le tour d'une autre voix, ou prend tout un passage, un « […] » qui ne compte pas en tient la place :
  // sans lui le tour commencerait par « , oui. » ou ressortirait vide.
  const parSegment = segments.map(() => []);
  let depuis = 0;
  for (const prise of prises) {
    let tete = false;
    while (depuis < places.length - 1 && places[depuis].to <= prise.start) depuis += 1;
    for (let at = depuis; at < places.length && places[at].from < prise.end; at += 1) {
      const place = places[at];
      if (place.to <= prise.start) continue;
      const text = place.text;
      let from = Math.max(prise.start, place.from) - place.from, to = Math.min(prise.end, place.to) - place.from;
      while (from < to && /\s/.test(text[from])) from += 1;
      while (to > from && /\s/.test(text[to - 1])) to -= 1;
      if (from >= to) continue;
      parSegment[place.index].push({ start: from, end: to, prise, suite: tete });
      tete = true;
    }
  }

  const occurrences = {};
  const result = segments.map((segment, position) => {
    const text = places[position].text, morceaux = [];
    let at = 0;
    for (const span of parSegment[position]) {
      if (span.start > at) morceaux.push({ texte: text.slice(at, span.start) });
      at = span.end;
      const { categorie, rang: n, remplacement } = span.prise;
      if (span.suite) {
        const entier = span.start === 0 && span.end === text.length, autreVoix = position > 0 && segment?.locuteur !== segments[position - 1]?.locuteur;
        if (entier || (autreVoix && !text.slice(0, span.start).trim())) morceaux.push({ texte: SUITE, masque: categorie, suite: true });
        continue;
      }
      morceaux.push({ texte: remplacement ?? `[${LIBELLES[categorie]} ${n}]`, masque: categorie });
      occurrences[categorie] = (occurrences[categorie] || 0) + 1;
    }
    if (at < text.length) morceaux.push({ texte: text.slice(at) });
    return { ...segment, texte: morceaux.map(part => part.texte).join(''), morceaux };
  });
  const table = [...formes.values()].filter(entry => ordre.has(`${entry.categorie}|${entry.n}`))
    .map(entry => ({ ...entry, n: ordre.get(`${entry.categorie}|${entry.n}`), formes: [...entry.formes] }))
    .sort((a, b) => a.categorie.localeCompare(b.categorie) || a.n - b.n);
  return { segments: result, occurrences, table, total: Object.values(occurrences).reduce((a, b) => a + b, 0) };
}
