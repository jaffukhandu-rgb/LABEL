import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName,normalizePhone } from './render.mjs';
test('valid guest name',()=>assert.equal(normalizeName('  Mr  MOHSIN '),'Mr MOHSIN'));
test('reject empty, control characters and injected filters',()=>{
  for(const name of ['', 'x\nx','%{evil}', 'x'.repeat(49)])assert.throws(()=>normalizeName(name));
});
test('normalize international phone',()=>assert.equal(normalizePhone('+91 98765 43210'),'919876543210'));
test('reject invalid phone',()=>{for(const phone of ['123','+0 12345678','+91abc12345'])assert.throws(()=>normalizePhone(phone));});
