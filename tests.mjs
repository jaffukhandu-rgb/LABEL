import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName,normalizePhone } from './render.mjs';
test('valid guest name',()=>assert.equal(normalizeName('  Mr  MOHSIN '),'Mr MOHSIN'));
test('reject empty, control characters and injected filters',()=>{
  for(const name of ['', 'x\nx','%{evil}', 'x'.repeat(49)])assert.throws(()=>normalizeName(name));
});
test('normalize international phone',()=>assert.equal(normalizePhone('+91 98765 43210'),'919876543210'));
test('reject invalid phone',()=>{for(const phone of ['123','+0 12345678','+91abc12345'])assert.throws(()=>normalizePhone(phone));});
test('accept guest names with hashtags and common punctuation',()=>{
  for(const name of ['#Mummy ki bagiya#', 'Mr. & Mrs. Khan', 'Family @ Home!', 'A/B: "Family"', 'O’Neil – Family', 'A+B=Family', '100% Family', 'A_1?']) {
    assert.equal(normalizeName(name),name);
  }
  assert.equal(normalizeName('  #Mummy\u00a0ki bagiya#  '),'#Mummy ki bagiya#');
});
test('retain safety and length limits for guest names',()=>{
  for(const name of ['   ', '\nName', 'Name\u0000', 'A\u200bB', '%{evil}', '<script>', '{Name}', 'a'.repeat(49)]) {
    assert.throws(()=>normalizeName(name));
  }
  assert.equal(normalizeName('#'+'a'.repeat(46)+'#').length,48);
});
