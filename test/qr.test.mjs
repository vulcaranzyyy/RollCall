import test from 'node:test';
import assert from 'node:assert/strict';
import { qrText, readQr } from '../js/qr.js';

const NOW = Date.parse('2027-01-03T11:00:00+07:00');
const ID = '3f2b8c1e-9a4d-4c53-8a51-0d5f7f3b9e21';

test('a fresh code names the child', () => assert.deepEqual(readQr(qrText(ID, NOW), NOW + 30000), { id: ID }));
test('an old screenshot is refused', () => assert.equal(readQr(qrText(ID, NOW), NOW + 121000).error, 'qr_old'));
test('a phone clock one minute ahead still works', () => assert.equal(readQr(qrText(ID, NOW + 60000), NOW).id, ID));
test('other codes are refused', () => {
  for (const text of ['', null, 'https://example.com', 'MISDINAR1|a', 'MISDINAR1|<b>|abc', `${qrText(ID, NOW)}|x`]) {
    assert.equal(readQr(text, NOW).error, 'qr_unknown');
  }
});
