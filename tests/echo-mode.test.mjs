import test from 'node:test';
import assert from 'node:assert/strict';
import {echoMode,echoWarning} from '../renderer/media.js';
for(const obtained of [true,false,'remote-only',undefined])test(`all non confirmé : ${obtained}`,()=>{
 const mode=echoMode({getSettings:()=>({echoCancellation:obtained}),getCapabilities:()=>({echoCancellation:[true,false,'all']})},'all');
 assert.match(echoWarning(mode).text,/casque/);assert.equal(mode.obtenu,obtained===undefined?null:String(obtained));
});
test('all obtenu : métadonnée conservée sans promesse acoustique',()=>{
 const mode=echoMode({getSettings:()=>({echoCancellation:'all'})},'all');assert.equal(echoWarning(mode),null);assert.equal(mode.obtenu,'all');
});
test('micro seul : ne pas demander all artificiellement',()=>assert.equal(echoWarning({demande:'true',obtenu:'true'}),null));
