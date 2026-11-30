import assert from 'node:assert/strict';
import test from 'node:test';
import {createQuickSaleSubmission} from '../shared/pos/quick-sale-submission.js';
import {buildSale} from '../extensions/quick-sale-used/src/logic.js';

const preset = {label: 'Used Blu-ray', condition: 'Used', format: 'Blu-ray'};
const sale = buildSale(preset, {price: '58.88', upc: '000111'});
const nextSale = buildSale(preset, {price: '3.99', upc: '000222'});

function mockCart(overrides = {}) {
  return {
    current: {value: {editable: true, lineItems: [{title: preset.label}]}},
    addCustomSale: async () => 'new-line',
    addLineItemProperties: async () => {},
    ...overrides,
  };
}

test('next draft opens immediately but a second submission waits for both POS writes', async () => {
  const item = Promise.withResolvers();
  const metadata = Promise.withResolvers();
  const calledMetadata = Promise.withResolvers();
  const writes = [];
  const cart = mockCart({
    addCustomSale(input) { writes.push(input); return item.promise; },
    addLineItemProperties(uuid, properties) {
      calledMetadata.resolve({uuid, properties});
      return metadata.promise;
    },
  });
  const sales = createQuickSaleSubmission(cart, () => {});
  let draft = sale;
  const adding = sales.submit(sale, true, () => { draft = null; });
  assert.equal(draft, null);
  draft = nextSale;
  assert.deepEqual(writes, [{...sale.item, title: 'Used Blu-ray (2)'}]);
  assert.equal(await sales.submit(draft, false), false);
  item.resolve('new-line');
  assert.deepEqual(await calledMetadata.promise, {uuid: 'new-line', properties: sale.properties});
  assert.equal(sales.current.savedCount, 0);
  assert.equal(await sales.submit(draft, true), false);
  metadata.resolve();
  assert.equal(await adding, true);
  assert.equal(sales.current.savedCount, 1);
  assert.equal(draft, nextSale);
  assert.equal(writes.length, 1);
});

test('rollback must finish before an explicit retry can resubmit the original item', async () => {
  const removing = Promise.withResolvers();
  const rollbackStarted = Promise.withResolvers();
  const removed = [];
  const writes = [];
  const cart = mockCart({
    async addCustomSale(item) { writes.push(item); return 'new-line'; },
    async addLineItemProperties() { throw new Error('metadata unavailable'); },
    removeLineItem(uuid) {
      removed.push(uuid);
      rollbackStarted.resolve();
      return removing.promise;
    },
  });
  const sales = createQuickSaleSubmission(cart, () => {});
  let resets = 0;
  const adding = sales.submit(sale, true, () => { resets++; });
  await rollbackStarted.promise;
  assert.deepEqual(removed, ['new-line']);
  assert.equal(await sales.submit(nextSale, true), false);
  removing.resolve();
  assert.equal(await adding, false);
  const failure = sales.current.failure;
  assert.equal(failure.payload, sale);
  assert.equal(failure.canRetry, true);
  assert.equal(await sales.submit(nextSale, true), false);
  cart.addLineItemProperties = async (uuid, properties) => {
    assert.equal(uuid, 'new-line');
    assert.deepEqual(properties, sale.properties);
  };
  assert.equal(await sales.retryFailure(failure), true);
  assert.equal(await sales.retryFailure(failure), false);
  const expected = {...sale.item, title: 'Used Blu-ray (2)'};
  assert.deepEqual(writes, [expected, expected]);
  assert.equal(resets, 1);
  assert.equal(sales.current.savedCount, 1);
});

test('uncertain cart writes require reconciliation and never offer a retry', async () => {
  for (const overrides of [
    {addCustomSale: async () => ''},
    {addCustomSale: async () => {throw new Error('Disconnected');}},
    {
      addLineItemProperties: async () => {throw new Error('Missing details');},
      removeLineItem: async () => {throw new Error('Disconnected');},
    },
  ]) {
    const sales = createQuickSaleSubmission(mockCart(overrides), () => {});
    assert.equal(await sales.submit(sale, true), false);
    assert.equal(sales.current.failure.canRetry, false);
    assert.equal(await sales.retryFailure(sales.current.failure), false);
    assert.equal(sales.current.savedCount, 0);
    sales.dismissFailure();
    assert.equal(sales.current.failure, null);
  }
});

test('add and close keeps the form intact while the cart is locked', async () => {
  const cart = mockCart({
    current: {value: {editable: false}},
    addCustomSale() { assert.fail('Locked cart must not be written'); },
  });
  const sales = createQuickSaleSubmission(cart, () => {});
  assert.equal(await sales.submit(sale, false, () => assert.fail('Unexpected form reset')), false);
  assert.equal(sales.current.failure.message, 'Cart is not editable.');
  assert.equal(sales.current.savedCount, 0);
});
