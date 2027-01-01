const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

async function bundle(entry, name) {
  const output = path.resolve('node_modules/.cache', name + '.cjs');
  await esbuild.build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: output, packages: 'external', define: { 'import.meta.env': '{}' } });
  return require(output);
}

(async () => {
  const api = await bundle('src/lib/shopify.ts', 'catalog-check');
  const items = await api.fetchProducts(48);
  assert.deepEqual(items.map(p => p.node.handle), ['king-jesus-tee', 'word-piece', 'purpose-life-tee']);
  for (const { node } of items) {
    assert.deepEqual(node.options.find(o => o.name === 'Size').values, ['M', 'L', 'XL', '2XL', '3XL']);
    assert.equal(node.availableForSale, true);
    assert.equal(node.priceRange.minVariantPrice.amount, '250');
    assert.equal(node.compareAtPrice.amount, '300');
    assert.equal(node.images.edges.length, 2);
    assert.match(node.images.edges[0].node.altText, /back$/);
    assert.match(node.images.edges[1].node.altText, /front$/);
    for (const { node: image } of node.images.edges) assert.ok(fs.existsSync('public' + image.url), image.url);
    for (const { node: variant } of node.variants.edges) {
      assert.equal(variant.availableForSale, true);
      assert.equal(variant.price.amount, node.priceRange.minVariantPrice.amount);
      assert.equal(variant.price.currencyCode, 'GHS');
    }
  }
  for (const handle of ['word-piece']) {
    const product = await api.fetchProductByHandle(handle);
    assert.deepEqual(product.options.find(o => o.name === 'Color').values, ['Black', 'White']);
    assert.equal(product.variants.edges.length, 10);
    for (const color of ['Black', 'White']) for (const size of ['M', 'L', 'XL', '2XL', '3XL']) {
      assert.equal(product.variants.edges.filter(v => v.node.selectedOptions.some(o => o.value === color) && v.node.selectedOptions.some(o => o.value === size)).length, 1);
    }
  }
  const kingOnlyBlack = await api.fetchProductByHandle('king-jesus-tee');
  assert.deepEqual(kingOnlyBlack.options.find(o => o.name === 'Color').values, ['Black']);
  assert.equal(kingOnlyBlack.variants.edges.length, 5);
  assert.ok(kingOnlyBlack.variants.edges.every(v => v.node.selectedOptions.some(o => o.name === 'Color' && o.value === 'Black')));
  const purpose = await api.fetchProductByHandle('purpose-life-tee');
  assert.deepEqual(purpose.options.find(o => o.name === 'Color').values, ['White']);
  assert.ok(purpose.tags.includes('new'));
  assert.ok(!purpose.tags.includes('coming-soon'));
  assert.deepEqual((await api.fetchProductsByTag('new')).map(p => p.node.handle), ['purpose-life-tee']);
  assert.equal((await api.fetchCollectionByHandle('frontpage')).products.length, 3);
  assert.equal((await api.searchProducts('word')).length, 1);
  assert.equal((await api.searchProducts('ashes')).length, 0);
  for (const handle of ['beauty-for-ashes-tee', 'jesus-is-lord-tee', 'thy-grace-cap', 'trusting-god-tee', 'more-than-gold-tee']) {
    assert.equal(await api.fetchProductByHandle(handle), null);
  }
  const word = items[1].node;
  const blackM = word.variants.edges.find(v => v.node.title === 'Black / M').node;
  const whiteXL = word.variants.edges.find(v => v.node.title === 'White / XL').node;
  const cartItem = v => ({ product: { node: word }, variantId: v.id, variantTitle: v.title, price: v.price, quantity: 1, selectedOptions: v.selectedOptions });
  const removedItem = { ...cartItem(blackM), product: { node: { ...word, handle: 'thy-grace-cap' } } };
  const obsoleteWhiteKing = { ...cartItem(whiteXL), product: { node: kingOnlyBlack }, variantId: 'demo-variant-demo-king-jesus-tee-white-XL' };
  const initial = { state: { items: [removedItem, obsoleteWhiteKing, cartItem(blackM)] }, version: 0 };
  global.localStorage = { getItem: () => JSON.stringify(initial), setItem: () => {}, removeItem: () => {} };
  const { useCartStore } = await bundle('src/stores/cartStore.ts', 'cart-check');
  assert.equal(useCartStore.getState().items.length, 1);
  useCartStore.getState().addItem(cartItem(whiteXL));
  assert.equal(useCartStore.getState().items.length, 2);
  assert.equal(useCartStore.getState().getTotalPrice(), 500);
  assert.equal(useCartStore.getState().items[1].variantTitle, 'White / XL');
  assert.deepEqual(useCartStore.getState().items[1].selectedOptions, whiteXL.selectedOptions);
  useCartStore.getState().addItem(removedItem);
  assert.equal(useCartStore.getState().items.length, 2);
  console.log('PASS: 3-product catalogue, exact asset paths/order, prices, new drop, 20 size/colour variants, search exclusions and cart reconciliation.');
})().catch(error => { console.error(error); process.exit(1); });
