// Le VAD officiel donne des intervalles du fichier original. Les silences entre
// intervalles d'une même fenêtre sont conservés : aucune piste n'est concaténée.
const fs=require('node:fs');
const {wavHeader}=require('./recorder');
const POLICY={max_span_s:30,pad_ms:200,min_speech_ms:250,min_silence_ms:require('./attribution.json').word_pause_split_s*1000,threshold:.5};

function pcm(file){
 const fd=fs.openSync(file,'r'),head=Buffer.alloc(44);let size;
 try{if(fs.readSync(fd,head,0,44,0)!==44)throw Error('Le son de travail est incomplet. Le fichier original est conservé.');size=fs.fstatSync(fd).size;}finally{fs.closeSync(fd);}
 if(head.toString('ascii',0,4)!=='RIFF'||head.toString('ascii',8,16)!=='WAVEfmt '||head.readUInt32LE(16)!==16||head.readUInt16LE(20)!==1
  ||head.readUInt16LE(22)!==1||head.readUInt32LE(24)!==16000||head.readUInt32LE(28)!==32000||head.readUInt16LE(32)!==2
  ||head.readUInt16LE(34)!==16||head.toString('ascii',36,40)!=='data'||head.readUInt32LE(4)!==size-8
  ||head.readUInt32LE(40)!==size-44||(size-44)%2)throw Error('Le son de travail est incomplet ou invalide. Le fichier original est conservé.');
 return {frames:(size-44)/2,rate:16000,duration:(size-44)/32000};
}

function parse(output,duration){
 const count=output.match(/^Detected (\d+) speech segments:\s*$/m);
 const intervals=[...output.matchAll(/^Speech segment (\d+): start = ([\d.]+), end = ([\d.]+)\s*$/gm)]
  .map(([,index,start,end])=>({index:Number(index),start:Number(start)/100,end:Number(end)/100}));
 if(!count||Number(count[1])!==intervals.length||intervals.some((r,i)=>r.index!==i||!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0
  // Silero traite des blocs de 512 échantillons ; la fin peut inclure ce
  // remplissage silencieux, puis l'arrondi à la centiseconde du CLI.
  ||r.start>=duration||r.end<=r.start||r.end>duration+512/16000+.01
  ||(i&&r.start+1e-8<intervals[i-1].end)))throw Error('La détection de parole a renvoyé des repères invalides. Le son est conservé.');
 return intervals.map(({start,end})=>({start,end:Math.min(end,duration)}));
}

function group(intervals){
 const windows=[];
 for(const row of intervals){const last=windows.at(-1);
  if(last&&row.end-last.start<=POLICY.max_span_s)last.end=row.end;
  else windows.push({...row});
 }
 return windows;
}

async function extract(source,target,window,cancelled){
 const first=Math.round(window.start*16000),last=Math.round(window.end*16000),input=await fs.promises.open(source,'r');
 let output;
 const write=async buffer=>{let at=0;while(at<buffer.length){const {bytesWritten}=await output.write(buffer,at,buffer.length-at);if(!bytesWritten)throw Error('Écriture audio interrompue.');at+=bytesWritten;}};
 try{
  output=await fs.promises.open(target,'wx',0o600);await write(wavHeader((last-first)*2));
  const buffer=Buffer.alloc(65536);let position=44+first*2,remaining=(last-first)*2;
  while(remaining){if(cancelled())throw Object.assign(Error('Transcription arrêtée. Le son est conservé.'),{cancelled:true});
   const {bytesRead}=await input.read(buffer,0,Math.min(buffer.length,remaining),position);
   if(!bytesRead)throw Error('Le son a changé pendant sa lecture.');await write(buffer.subarray(0,bytesRead));position+=bytesRead;remaining-=bytesRead;
  }
 }finally{await input.close();if(output)await output.close();}
}

function relocate(result,window){
 const duration=window.end-window.start;
 // Un horaire hors du PCM n'est pas corrigé par interpolation. Le texte reste
 // entier dans la fenêtre connue, sans faux horaires de mots ni voix majoritaire.
 const unsafe=result.segments.some(row=>row.debut<0||row.fin>duration+.011||row.mots?.some(w=>w.debut<0||w.fin>duration+.011));
 if(unsafe)return {segments:result.text.trim()?[{debut:window.start,fin:window.end,texte:result.text.trim(),timing_status:'coarse'}]:[],coarse:true};
 return {segments:result.segments.map(row=>({...row,debut:row.debut+window.start,fin:row.fin+window.start,
  ...(row.mots?{mots:row.mots.map(w=>({...w,debut:w.debut+window.start,fin:w.fin+window.start}))}:{})})),coarse:false};
}

module.exports={POLICY,pcm,parse,group,extract,relocate};
