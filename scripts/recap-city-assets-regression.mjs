import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import load from './helpers/load-ts.cjs';
const {recapBackgrounds,recapFormats}=load('src/lib/sessionRecapImage.ts');
const approved=[
 {id:'blue-tower',label:'Blue Tower',sha256:'a4e83b283b8b2d176de470d88d4e29ed3793a4d1aa5303faa524ce18c206046c'},
 {id:'cloud-towers',label:'Cloud Towers',sha256:'cf90454395ed7138b98e5ad562bec7408fde9824a2a744014d3c56bbf40b4c60'},
];
test('city backgrounds retain the exact approved PNG bytes and source dimensions',()=>{
 for(const asset of approved){
  const entry=recapBackgrounds.find(b=>b.id===asset.id);assert.equal(entry?.label,asset.label);assert.equal(entry?.src,`/recaps/${asset.id}.png`);
  const bytes=readFileSync('public'+entry.src);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[941,1672]);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256,'Do not resize or lossily recompress approved assets');
 }
});
test('new recap artwork covers the story export and the wide photo crop at full output resolution',()=>{
 const story=recapFormats.find(f=>f.id==='story'), wide=recapFormats.find(f=>f.id==='wide');
 for(const id of ['cable-span','night-line','oculus']){
  const {src}=recapBackgrounds.find(b=>b.id===id), bytes=readFileSync('public'+src);
  // The masters are opaque, single-frame WebPs. Support both lossy and lossless encoding.
  assert.equal(bytes.toString('ascii',8,12),'WEBP',src);
  const tag=bytes.toString('ascii',12,16); let width,height;
  if(tag==='VP8L'){
   assert.equal(bytes[20],0x2f,src); const packed=bytes.readUInt32LE(21);
   width=(packed&0x3fff)+1; height=((packed>>>14)&0x3fff)+1;
  }else{
   assert.equal(tag,'VP8 ',src); assert.deepEqual([...bytes.subarray(23,26)],[0x9d,0x01,0x2a],src);
   width=bytes.readUInt16LE(26)&0x3fff; height=bytes.readUInt16LE(28)&0x3fff;
  }
  assert.ok(width>=story.width && height>=Math.max(story.height,Math.ceil(wide.height*1.7)),`${id}: ${width}×${height} falls short of the largest draw`);
 }
});
test('architecture series preserves every existing preset and export size',()=>{
 assert.equal(new Set(recapBackgrounds.map(b=>b.id)).size,recapBackgrounds.length);
 assert.deepEqual(recapBackgrounds.filter(b=>!approved.some(a=>a.id===b.id)),[
  {id:'new-york',label:'New York',src:'/recaps/new-york.webp'},
  {id:'london',label:'London',src:'/recaps/london.webp'},
  {id:'asia',label:'Asia',src:'/recaps/asia.webp'},
  {id:'cable-span',label:'Cable Span',src:'/recaps/cable-span.webp'},
  {id:'night-line',label:'Night Line',src:'/recaps/night-line.webp'},
  {id:'oculus',label:'Oculus',src:'/recaps/oculus.webp'},
  {id:'plain',label:'Plain',src:''},
 ]);
 assert.deepEqual(recapFormats.map(({id,width,height})=>({id,width,height})),[{id:'wide',width:2160,height:1160},{id:'story',width:1080,height:1920},{id:'feed',width:1080,height:1350},{id:'square',width:1080,height:1080}]);
});
