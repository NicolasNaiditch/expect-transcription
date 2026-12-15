const test = require('node:test'), assert = require('node:assert/strict');
const { parseWhisper } = require('../main/word-timing');
const fragment = (text, from, to) => ({ text, offsets: { from, to } });

test('les horaires des segments VAD restent sur l’original ; tokens faux ignorés et français recomposé',()=>{
  const input = { transcription: [fragment(' L’',30300,30400),fragment('accès',30400,30800),fragment(' n’est',30900,31200),fragment(' pas',31200,31500),fragment(' validé.',31500,32000)] };
  for (const row of input.transcription) row.tokens=[{text:row.text,offsets:{from:0,to:100}}];
  const out=parseWhisper(input);
  assert.equal(out.text,'L’accès n’est pas validé.\n');assert.equal(out.timing_status,'word-segments');
  assert.equal(out.segments[0].debut,30.3);assert.equal(out.segments[0].fin,32);
  assert.equal(out.segments[0].mots[0].texte,' L’accès');
  assert.equal(out.segments[0].mots.map(w=>w.texte).join(''),' L’accès n’est pas validé.');
});
test('les pauses sont conservées et une sortie grossière ne reçoit pas de faux mots horodatés',()=>{
 const fine=parseWhisper({transcription:[fragment(' Bonjour.',1000,2000),fragment(' Merci.',30000,31000)]});
 assert.deepEqual(fine.segments.map(s=>s.debut),[1,30]);
 const old=parseWhisper({transcription:[fragment(' Une phrase entière.',0,4000)]});
 assert.equal(old.timing_status,'coarse');assert.equal(old.segments[0].mots,undefined);
 const unordered=parseWhisper({transcription:[fragment(' Oui.',2000,3000),fragment(' Non.',1000,2000)]});
 assert.equal(unordered.timing_status,'coarse');assert.equal(unordered.text,'Oui.\nNon.\n');
});
test('un fragment blanc sépare les mots sans effacer une négation',()=>{
 const out=parseWhisper({transcription:[fragment(' Je',0,100),fragment(' ',100,110),fragment('ne',110,200),fragment(' dis',200,300),fragment(' pas.',300,400)]});
 assert.equal(out.text,'Je ne dis pas.\n');
 assert.equal(out.segments.flatMap(s=>s.mots).map(w=>w.texte).join(''),' Je ne dis pas.');
 assert.deepEqual(parseWhisper({transcription:[fragment(' ',0,10)]}).segments,[]);
});

test('le raccordement suit les mêmes contre-exemples que l’assistant Python',()=>{
 const Module=require('node:module'),load=Module._load;
 Module._load=function(name,...args){return name==='electron'?require('./stubs/electron'):load.call(this,name,...args);};
 const {assign}=require('../main/diarizer');Module._load=load;
 const fixtures=require('./fixtures/speaker-attribution.json');
 for(const fixture of fixtures){
  const row=fixture.row,turns=fixture.turns.map(t=>({debut:t.start,fin:t.end,voix:t.speaker_id}));
  const converted={debut:row.start,fin:row.end,texte:row.text,...(row.words?{mots:row.words.map(w=>({texte:w.word,debut:w.start,fin:w.end}))}:{})};
  const out=assign([converted],{voix:turns},null);
  const names=new Map([...new Set(fixture.expected.filter(Boolean))].map((id,i)=>[id,'v'+(i+1)]));
  assert.deepEqual(out.segments.map(s=>s.locuteur||null),fixture.expected.map(id=>id?names.get(id):null),fixture.name);
  assert.equal(out.segments.map(s=>s.texte).join('').replace(/\s/g,''),row.text.replace(/\s/g,''),fixture.name);
 }
});
