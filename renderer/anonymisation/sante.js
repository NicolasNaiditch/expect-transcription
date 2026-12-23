// Mots à majuscule qu'on entend dans un entretien de santé et qui n'identifient personne : médicaments,
// maladies et examens désignés par un nom propre, services et applications. Écrits à la main (aucune source
// copiée), pliés (sans accent, en minuscules). Un médicament absent d'ici est masqué comme un nom : c'est le
// côté sûr du réglage, et il suffit de l'ajouter.
const set = words => new Set(words.split(/\s+/).filter(Boolean));

export const COURANTS = set(`doliprane dafalgan efferalgan paracetamol ibuprofene advil nurofen aspirine aspegic kardegic tahor crestor eliquis
  xarelto pradaxa previscan coumadine lovenox innohep levothyrox euthyrox metformine glucophage stagid januvia janumet ozempic trulicity victoza
  lantus toujeo novorapid humalog apidra tresiba abasaglar fiasp insuline ventoline seretide symbicort spiriva cortisone solupred prednisone
  prednisolone medrol lexomil xanax valium temesta seresta stilnox imovane zopiclone zolpidem prozac deroxat seroplex zoloft effexor laroxyl
  lyrica neurontin tramadol topalgic ixprim contramal codeine morphine skenan oxycontin oxynorm actiskenan durogesic fentanyl lamaline izalgi
  acupan spasfon smecta gaviscon inexium mopral omeprazole esomeprazole pantoprazole imodium motilium primperan vogalene modopar sinemet
  stalevo requip sifrol azilect mantadix aricept ebixa exelon depakine keppra lamictal tegretol rivotril methotrexate humira enbrel remicade
  plaquenil cortancyl imurel cellcept tysabri copaxone avonex rebif aubagio tecfidera gilenya ocrevus tamoxifene femara arimidex herceptin
  taxol taxotere keytruda opdivo amoxicilline augmentin clamoxyl zithromax orelox pyostacine bactrim flagyl lasilix aldactone bisoprolol
  cardensiel detensiel amlodipine amlor ramipril triatec coversyl perindopril kenzen candesartan aprovel irbesartan cozaar losartan plavix
  clopidogrel brilique ezetrol atorvastatine simvastatine zocor rosuvastatine uvedose zymad speciafoldine tardyferon fumafer kaleorid forlax
  movicol duphalac lactulose dexeryl diprosone betneval voltarene ketoprofene profenid biprofenid colchicine zyloric allopurinol adenuric
  fosamax prolia forsteo viagra cialis mirena nexplanon lutenyl utrogestan duphaston clomid ritaline concerta strattera abilify risperdal
  zyprexa xeplion tercian loxapac haldol lithium teralithe depakote subutex methadone champix nicopatch nicorette truvada descovy biktarvy
  triumeq genvoya gardasil prevenar pfizer moderna astrazeneca janssen betadine biseptine dakin vaseline biafine arnica homeopathie
  lyme basedow raynaud charcot hashimoto hodgkin kaposi verneuil meniere dupuytren horton behcet gougerot sjogren guillain barre willebrand
  marfan ehlers danlos turner klinefelter asperger tourette huntington paget addison cushing wilson gaucher fabry duchenne steinert
  bechterew crohn parkinson alzheimer down korsakoff creutzfeldt jakob lapeyronie osgood schlatter scheuermann
  doppler holter glasgow apgar rankin barthel braden norton karnofsky babinski lasegue heimlich valsalva
  discord crous moodle slack trello notion canva spotify deezer airbnb booking blablacar sncf ratp tgv ter rer uber deliveroo paypal lydia
  ameli doctolib maiia qare livi medadom mondossier monespacesante tiktok snapchat signal telegram messenger skype pinterest twitch reddit
  carrefour leclerc auchan lidl intermarche monoprix picard ikea decathlon fnac darty amazon cdiscount vinted leboncoin
  urssaf mutuelle secu mdph cpam caf ars has chu chr chs ehpad ssiad saad samsah savs ime itep esat sessad camsp cmp cmpp cattp udaf
  hopital hopitaux clinique universite faculte ligue mutuelle master licence yoga pilates aid bus tram metro urgences pharmacie mairie
  prefecture samu pompiers police gendarmerie tribunal
  irm scanner pet tep ecg eeg emg avc ait bpco sep sla tdah toc vih sida hta imc qi smic rsa aah apa pch aeeh rqth ald cmu css ame`);

// Régions, pays et ensembles de plusieurs mots que les lexiques copiés n'ont pas : ils restent lisibles.
export const GRANDS_LIEUX = new Set(['ile de france', 'etats unis', 'royaume uni', 'pays bas', 'outre mer', 'hauts de france', 'grand est',
  'nouvelle aquitaine', 'auvergne rhone alpes', 'centre val de loire', 'bourgogne franche comte', 'pays de la loire',
  'provence alpes cote d azur', 'la reunion', 'nouvelle caledonie', 'cote d ivoire', 'burkina faso', 'arabie saoudite', 'coree du sud',
  'afrique du sud', 'nouvelle zelande', 'emirats arabes unis', 'republique tcheque', 'dom tom', 'amerique', 'afrique', 'asie', 'oceanie',
  'maghreb', 'antilles', 'guadeloupe', 'martinique', 'guyane', 'mayotte', 'corse', 'amerique du nord', 'amerique du sud', 'amerique latine',
  'moyen orient', 'union europeenne', 'grande bretagne', 'pays basque', 'pays de galles', 'cote d azur',
  // Les départements à plusieurs mots : ceux d'un seul mot sont déjà dans les lexiques copiés.
  'alpes de haute provence', 'hautes alpes', 'alpes maritimes', 'bouches du rhone', 'charente maritime', 'corse du sud', 'haute corse',
  'cote d or', 'cotes d armor', 'eure et loir', 'haute garonne', 'ille et vilaine', 'indre et loire', 'loir et cher', 'haute loire',
  'loire atlantique', 'lot et garonne', 'maine et loire', 'haute marne', 'meurthe et moselle', 'pas de calais', 'puy de dome',
  'pyrenees atlantiques', 'hautes pyrenees', 'pyrenees orientales', 'bas rhin', 'haut rhin', 'haute saone', 'saone et loire', 'haute savoie',
  'seine maritime', 'seine et marne', 'deux sevres', 'tarn et garonne', 'haute vienne', 'territoire de belfort', 'hauts de seine',
  'seine saint denis', 'val de marne', 'val d oise']);

// Expressions où un prénom ou un nom n'est celui de personne : maladies éponymes à plusieurs noms, tournures figées.
export const EXPRESSIONS = new Set(['charcot marie tooth', 'gilles de la tourette', 'guillain barre', 'ehlers danlos', 'creutzfeldt jakob',
  'osgood schlatter', 'gougerot sjogren', 'tendon d achille', 'talon d achille', 'pomme d adam', 'cousin germain', 'cousine germaine',
  'cousins germains', 'cousines germaines', 'ile maurice', 'saint graal', 'mont blanc', 'pere noel', 'jean foutre', 'marie jeanne',
  'coup de jarnac', 'fil d ariane', 'epee de damocles', 'boite de pandore', 'complexe d oedipe', 'syndrome de down', 'bon samaritain',
  'mon espace sante', 'pole emploi', 'sciences po', 'que choisir', 'qi gong', 'croix rouge', 'france assos sante', 'ligue contre le cancer',
  'restos du coeur', 'secours populaire', 'secours catholique', 'medecins du monde', 'medecins sans frontieres', 'education nationale']);
