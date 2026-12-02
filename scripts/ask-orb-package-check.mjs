// Verify the actual shipped site, not whether old records remain on disk.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,relative} from 'node:path';
const root='dist';
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(join(dir,d.name)):[join(dir,d.name)]);}
const files=walk(root);const retired=files.filter(f=>/(?:^|[/\\])(?:cova-passport-product\.|passport-[^/\\]*material|passport-inter-tight|public-passport-example)/i.test(relative(root,f)));
assert.deepEqual(retired.map(f=>relative(root,f)),[], 'Do not ship the old card material, product photo, or export font.');
const css=files.filter(f=>f.endsWith('.css')).map(f=>readFileSync(f,'utf8')).join('\n');
for(const name of ['.session-progression .level-heading','.passport-holo-stage'])assert(!css.includes(name),`Unused Passport-only styles shipped: ${name}`);
assert(files.some(f=>f.endsWith('.js') && readFileSync(f,'utf8').includes('ask-cova')), 'New Ask Cova route must be present in the production build');
console.log('PASS: Ask Cova bundle present, retired Passport product assets absent.');
