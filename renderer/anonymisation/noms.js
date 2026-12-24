// Prénoms et noms de famille courants en France, écrits à la main (aucune source copiée) : ils servent à
// reconnaître une personne là où la majuscule ne prouve rien (début de phrase) ou manque (prénom en minuscules).
// Ce ne sont pas des listes de référence : un nom absent d'ici se masque encore par sa majuscule au milieu
// d'une phrase, par une civilité ou par une présentation. Tout est plié (sans accent, en minuscules).
const set = words => new Set(words.split(/\s+/).filter(Boolean));

export const PRENOMS = set(`jean pierre michel andre philippe alain jacques bernard claude daniel christian patrick nicolas christophe francois eric
  laurent frederic stephane david olivier julien thomas alexandre sebastien vincent maxime antoine guillaume romain kevin mathieu matthieu
  benjamin florian jeremy anthony adrien hugo lucas louis gabriel arthur jules leo raphael paul adam nathan ethan noah mohamed mohammed ahmed ali
  karim mehdi yanis rayan enzo theo tom clement quentin alexis valentin simon damien cedric fabrice franck gilles herve jerome ludovic marc
  pascal sylvain thierry xavier yves denis didier dominique emmanuel gerard henri joel marcel maurice raymond rene robert roger serge bruno
  cyril arnaud aurelien baptiste bastien charles edouard etienne felix gael gregory jordan loic martin mathis matteo noe oscar sacha samuel
  timothee tristan victor william youssef ibrahim moussa amine bilal hamza idris ilyes nassim omar samir sofiane walid yacine younes
  marie nathalie isabelle sylvie catherine christine francoise martine monique nicole sandrine valerie veronique sophie celine stephanie
  aurelie julie camille laura lea manon chloe emma ines jade louise alice lina rose anna mila ambre juliette lucie sarah pauline marion claire
  anne helene elodie emilie caroline laure laetitia melanie virginie audrey charlotte clara margaux mathilde oceane justine morgane amandine
  anais alexandra agnes brigitte chantal colette danielle denise florence genevieve jacqueline jeanne josiane madeleine michele odile patricia
  sabrina sonia corinne karine delphine cecile fabienne gaelle ludivine myriam nadia fatima aicha yasmine leila salma amina nour zoe eva nina
  elise agathe apolline victoire adele romane elsa margot lola maelys lou capucine berenice coralie estelle jessica jennifer melissa vanessa
  severine solene tiphaine laurence beatrice evelyne josette lucienne simone suzanne yvette yvonne paulette ginette odette huguette marjorie
  georges joseph lucien albert alfred ernest auguste augustin achille gustave leon emile eugene fernand gaston germain gilbert guy hubert
  luc lionel fabien florent franck regis remi remy rodolphe samy sami yann yannick yoann johan jonathan mickael michael steven dylan bryan
  erwan ronan gwenael mael maelle malo soizic gwenaelle nolwenn enora maiwenn yannig loig pierrick corentin gurvan tanguy
  aminata fatou fatoumata mariam awa aissatou kadiatou mamadou ousmane ibrahima abdoulaye boubacar cheikh modou amadou seydou oumar
  khadija rachid said farid djamel abdel abdelkader mustapha mustafa fatiha malika samia linda nabil reda hicham hakim kamel nordine
  soraya zohra latifa naima houria samira farida karima hanane ikram imane sofia rania lamia assia
  maria jose juan carlos antonio manuel paulo joao ana fernando luis miguel pedro rosa lucia carmen dolores pilar
  giovanni marco luca chiara giulia francesca paolo matteo andrea
  mehmet ayse fatma emre elif zeynep murat
  linh minh thi anh mai
  magali muriel ghislaine bernadette therese lucette raymonde andree renee georgette germaine henriette leonie eugenie fernande gisele
  mireille nadine noelle pascale regine roselyne sylviane viviane arlette annick annie christelle christiane claudine eliane
  kelly cindy laurie lisa lise lison maeva mathilda noemie ophelie priscilla rachel rebecca samantha tatiana
  axel bastian diego eliott gabin isaac liam lenny lorenzo marius mathias milo nael naim nino nolan robin soren tiago timeo valentine
  thibault thibaut gauthier gautier geoffroy ghislain gregoire hadrien cesar come constantin edgar leopold
  clemence constance eleonore faustine garance heloise hortense iris jeanne josephine leonore lilou lison louane louna lucile maya
  melina meline mia nora olivia salome suzie thais yael zelie`);

// Prénoms qui sont aussi des mots courants : écrits en minuscules, ou seuls en début de phrase sans verbe
// derrière eux, ils ne prouvent pas une personne (« une rose », « la pierre », « elle se marie »).
export const PRENOMS_AMBIGUS = set(`pierre rose marc claire clement marie marine jade ambre charlotte madeleine capucine victoire louis marcel
  pascal roger serge romane florence jules oscar olivier maxime romain benjamin amine mai guy luc said rosa pilar iris constance clemence
  garance manuel auguste
  eve prudence aime desire fidele modeste parfait placide`);

export const NOMS = set(`martin bernard thomas robert richard durand dubois moreau laurent simon michel lefebvre lefevre leroy david bertrand
  morel fournier girard bonnet dupont lambert rousseau vincent muller faure andre mercier blanc guerin boyer garnier
  francois legrand gauthier garcia perrin robin clement morin nicolas henry roussel mathieu gautier masson marchand duval denis dumont
  lemaire noel meyer dufour meunier brun blanchard giraud joly riviere lucas brunet gaillard barbier arnaud martinez gerard
  roche renard schmitt leroux colin vidal caron picard roger fabre aubert lemoine renaud dumas lacroix olivier philippe bourgeois
  pierre benoit rey leclerc payet rolland leclercq guillaume lecomte lopez jean dupuy guillot hubert berger carpentier sanchez dupuis
  moulin louis deschamps huet vasseur perez boucher fleury royer klein jacquet adam paris poirier marty aubry guyot carre charles
  renault charpentier menard maillard baron bertin bailly herve schneider fernandez collet leger bouvier julien prevost millet
  perrot daniel cousin germain breton besson langlois remy pelletier leveque perrier leblanc barre lebrun marchal weber mallet
  hamon boulanger jacob monnier michaud rodriguez guichard gillet etienne grondin poulain tessier chevallier collin chauvin
  bouchet gay lemaitre benard marechal humbert reynaud antoine hoarau perret barthelemy cordier pichon lejeune gilbert lamy
  delaunay pasquier carlier laporte gomez goncalves fernandes ferreira pereira rodrigues martins dos santos da silva alves lopes
  diallo traore camara diarra coulibaly kone toure sow ba ndiaye diop fall sy cisse keita sylla bah barry sidibe konate dembele
  benali benamar belkacem bouaziz haddad hamdi khelifi mansouri meziane saidi slimani touati ziani amrani bennani el idrissi
  nguyen tran pham le hoang vu vo dang bui
  kowalski nowak wisniewski kaminski lewandowski zielinski szymanski
  rossi russo ferrari esposito bianchi romano colombo ricci marino greco
  yilmaz kaya demir sahin celik yildiz ozturk aydin
  lemoine lefort lenoir lebon lebreton lecoq ledoux lefranc legros lejeune lemarchand lepage leprince leriche lesage letellier levasseur
  delattre delmas delorme delaporte delahaye deschamps desbois descamps devaux dubreuil duchemin duclos ducrocq dufresne duhamel dujardin
  dumoulin dupre durieux dutertre duverger besnard bigot billard bodin bonneau bouchard boulay bourdon bousquet boutin briand brossard
  cartier chabert chambon chapuis charrier chartier chevrier clerc combes cornu coste couturier crepin daviaud drouet favre ferrand
  foucher gaudin geoffroy gervais godard gosselin grandjean granger guibert guilbert guillon guillou hardy imbert jacquot jourdan
  labbe lacombe lafont lagarde laine lasserre launay lavigne lebas maire mahe maury merle mignot moulin mounier navarro normand
  ollivier pages pascal peltier pineau pons potier pruvost raynaud regnier ribeiro rigaud rocher roux roy sabatier salmon sauvage
  seguin tanguy texier thibault thierry tournier turpin vallet valette verdier vial vigneron voisin`);

// Noms de famille qui sont aussi des mots courants : seuls en début de phrase, ils ne prouvent rien ; repris en
// minuscules après avoir été masqués ailleurs, ils restent lisibles (« petit », « blanc », « le maire »).
export const MOTS_AMBIGUS = set(`petit petite grand grande blanc blanche noir noire brun brune roux rousse rouge vert verte gris grise jaune
  maire boucher boulanger berger marchand meunier charpentier chevalier masson fontaine moulin riviere pont roche rocher mont val bois
  foret champ champs pre croix page carre roi comte duc baron marquis prince cardinal moine abbe pretre pasteur clerc sergent capitaine marechal
  chapelle eglise maison chateau ville bourg lac etang plaine colline montagne vallee cote port pic tour tours nice sens saintes vienne
  bordeaux champagne bourgogne cognac orange lourdes rennes tulle grasse vichy guise paris lyon noel leger legere jeune vieux vieille
  bon bonne beau belle court courte long longue gros grosse joly joli jolie gay sage riche fort forte franc doux douce
  hardy sauvage voisin voisine cousin cousine normand breton parisien picard lorrain allemand langlois juste constant prudence
  marguerite violette olive aurore reine lune etoile soleil fleur fleury salmon merle renard loup lion lelievre cochet coq pigeon
  laine lamy ami amie labbe saint sainte
  david denis vincent thomas robert richard simon michel laurent bernard martin nicolas francois andre lucas henry gerard
  guillaume arnaud benoit hubert antoine etienne daniel julien charles herve remy thierry thibault tanguy adam jacob jean louis roger
  pierre philippe olivier clement gilbert germain pascal colin collin robin mathieu gautier gauthier mahe
  mai mars avril juin juillet aout septembre octobre novembre decembre janvier fevrier
  point barre bas haut droit gauche centre nord sud est ouest
  dos santos da silva le ba sy sow fall vu vo`);
