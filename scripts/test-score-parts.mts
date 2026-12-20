import assert from 'node:assert/strict';
import {splitScore} from '../src/utils/scoreParts.ts';
const midi=Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107,0,0,0,27,
0,192,40,0,193,73,0,144,60,90,0,145,64,90,131,96,128,60,0,0,129,64,0,0,255,47,0]);
const parts=splitScore(midi.buffer);
assert.equal(parts.length,2);
assert.match(parts[0].name,/Скрипка/);
assert.match(parts[1].name,/Флейта/);
assert.throws(()=>splitScore(midi.slice(0,15).buffer));
