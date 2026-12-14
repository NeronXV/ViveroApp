import test from 'node:test';
import assert from 'node:assert/strict';
import {detailFields} from '../src/plant-details.js';
test('plant height, references and care reject malformed data without inventing values',()=>{
 assert.deepEqual(detailFields({maximum_height_cm:null,light_type:'',special_care:'  Nota  '}),{maximum_height_cm:null,light_type:'',special_care:'Nota'});
 for(const maximum_height_cm of [0,-1,'5',NaN,Infinity,1.234,100000000])assert.throws(()=>detailFields({maximum_height_cm}));
 assert.throws(()=>detailFields({presentation_id:0}));assert.throws(()=>detailFields({light_type:'x'.repeat(161)}));assert.throws(()=>detailFields({special_care:'\0'}));
});
