import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {nextUniqueCustomSaleTitle} from '../shared/pos/quick-sale-submission.js';

const EXTENSIONS = [
  'quick-sale-new',
  'quick-sale-used',
  'quick-sale-other',
  'quick-sale-new-dvd',
  'quick-sale-new-bluray',
  'quick-sale-used-dvd',
  'quick-sale-used-bluray',
  'quick-sale-used-cd',
  'quick-sale-used-game',
  'quick-sale-used-vinyl',
  'legendary-pos-quick-sale',
];

for (const extension of EXTENSIONS) {
  test(`${extension} uses the shared cart or title allocator`, () => {
    const source = readFileSync(new URL(`../extensions/${extension}/src/Modal.jsx`, import.meta.url), 'utf8');
    if (extension === 'legendary-pos-quick-sale') {
      assert.match(source, /addCustomSale\(\{\.\.\.payload\.item, title: nextUniqueCustomSaleTitle\(/);
    } else {
      assert.match(source, /createQuickSaleSubmission\(shopify\.cart,/);
      assert.doesNotMatch(source, /\.addCustomSale\(/);
    }
  });
}

test('duplicate custom sales get distinct titles', () => {
  const title = nextUniqueCustomSaleTitle;
  const original = [{title: 'Used DVD', price: 5.99, properties: {UPC: '000001'}}];
  assert.equal(title('Used DVD', undefined), 'Used DVD');
  assert.equal(title('Used DVD', []), 'Used DVD');
  assert.equal(title('Used DVD', original), 'Used DVD (2)');
  assert.equal(title('Used DVD', [
    ...original,
    {title: 'Used DVD (2)', price: 5.99, properties: {UPC: '000002'}},
    {title: 'Used DVD (4)', price: 9.99},
  ]), 'Used DVD (3)');
  assert.equal(title('Used DVD', [{title: 'Used Blu-ray'}]), 'Used DVD');
  assert.equal(title('Used DVD', [{title: 'Used DVD (2)'}]), 'Used DVD');
  assert.equal(title('Used DVD', [{title: 'Used DVD', price: 12}]), 'Used DVD (2)');
  assert.deepEqual(original, [{title: 'Used DVD', price: 5.99, properties: {UPC: '000001'}}]);
});
