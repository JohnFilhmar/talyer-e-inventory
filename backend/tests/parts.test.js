import request from 'supertest';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson } from './setup/testHelpers.js';
import ActivityLog from '../src/models/ActivityLog.js';
import Branch from '../src/models/Branch.js';
import Category from '../src/models/Category.js';
import MotorcycleModel from '../src/models/MotorcycleModel.js';
import PartKind from '../src/models/PartKind.js';
import PartPiece from '../src/models/PartPiece.js';
import Product from '../src/models/Product.js';
import SalesOrder from '../src/models/SalesOrder.js';
import Stock from '../src/models/Stock.js';
import partRoutes from '../src/routes/partRoutes.js';
import productRoutes from '../src/routes/productRoutes.js';
import publicRoutes from '../src/routes/publicRoutes.js';
import reportRoutes from '../src/routes/reportRoutes.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import serviceRoutes from '../src/routes/serviceRoutes.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import { reconcile } from '../src/utils/reconcileReservations.js';
import { PRODUCT_UPLOADS_DIR } from '../src/utils/uploadsPath.js';

const app = express();
app.use(express.json());
app.use('/api/parts', partRoutes);
app.use('/api/products', productRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/stock', stockRoutes);
app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

let photo;
let admin;
let seller;
let main;
let second;
let gasket;
const uploaded = new Set(fs.existsSync(PRODUCT_UPLOADS_DIR) ? fs.readdirSync(PRODUCT_UPLOADS_DIR) : []);
const newPhotos = () => fs.readdirSync(PRODUCT_UPLOADS_DIR).filter((name) => !uploaded.has(name));

const call = (method, url, as = admin, body) => request(app)[method](`/api${url}`).set('Authorization', `Bearer ${as.token}`).send(body);
const FORM = {
  description: 'Rusty clutch spring', shape: 'spring', condition: 'rusty', safety: 'no', catalogueSearch: 'clutch spring',
  measurements: { length: 40 }, tags: ['clutch'], suggestedPrice: 90,
};
const post = (form = {}, as = seller, withPhoto = true) => {
  const sent = request(app).post('/api/parts/pieces').set('Authorization', `Bearer ${as.token}`)
    .field('details', JSON.stringify({ ...FORM, ...form }));
  return withPhoto ? sent.attach('image', photo, { filename: 'part.jpg', contentType: 'image/jpeg' }) : sent;
};
const decide = (piece, body, as = admin) => call('post', `/parts/pieces/${piece._id}/decision`, as, body);
/** A piece an admin has already priced. */
const forSale = async (form = {}, price = 100) => {
  const piece = (await post(form)).body.data;
  const res = await decide(piece, { decision: 'for_sale', price, newKindName: 'Clutch spring' });
  expect(res.body.message).toBe('Decision saved');
  return res.body.data;
};
const sell = (items, { as = seller, branch = main, ...rest } = {}) =>
  call('post', '/sales', as, {
    branch: String(branch._id), customer: { name: 'Ana' }, paymentMethod: 'cash', amountPaid: 0, ...rest,
    items: items.map((item) => ({ quantity: 1, ...item })),
  });
const stateOf = async (piece) => (await call('get', `/parts/pieces/${piece._id}`)).body.data.state;
const listed = async (query, as = admin) => (await call('get', `/parts/pieces?${query}`, as)).body.data.map(({ number }) => number);

const makeBranch = (name, code, settings) =>
  Branch.create({
    name, code, settings,
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: `${code.toLowerCase()}@branch.com` },
  });

beforeAll(async () => {
  await dbHandler.connect();
  await Promise.all([ActivityLog, PartKind, PartPiece].map((model) => model.init()));
  photo = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#a52' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  // Sells without stock, as Main Branch does: a single part must still sell once.
  main = await makeBranch('Main', 'MAIN', { allowNegativeStock: true });
  second = await makeBranch('Second', 'SEC', { allowNegativeStock: true });
  admin = await createTestAdmin();
  seller = await createTestSalesperson(main._id);
  const category = await Category.create({ name: 'Gaskets', code: 'GAS' });
  gasket = await Product.create({ name: 'Gasket', category: category._id, costPrice: 60, sellingPrice: 100 });
  await Stock.create({ product: gasket._id, branch: main._id, quantity: 10, costPrice: 60, sellingPrice: 100 });
});
afterEach(async () => {
  await dbHandler.clearDatabase();
  for (const name of newPhotos()) fs.unlinkSync(path.join(PRODUCT_UPLOADS_DIR, name));
});
afterAll(() => dbHandler.closeDatabase());

describe('sending a part', () => {
  it('waits for an admin, holds no stock, and shows a salesperson no cost', async () => {
    const res = await post({ price: 5, costPrice: 1 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ number: 'U-0001', status: 'waiting', state: 'waiting', suggestedPrice: 90, branch: { name: 'Main' } });
    expect(res.body.data.sellingPrice).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('costPrice');
    expect(await Product.countDocuments({ unlistedPart: true })).toBe(0);
  });

  it.each([
    ['a photo', {}, false], ['a catalogue search', { catalogueSearch: ' ' }, true], ['a shape', { shape: 'blob' }, true],
    ['the safety question', { safety: undefined }, true], ['a condition', { condition: undefined }, true], ['a description', { description: '' }, true],
  ])('is refused without %s, and keeps no photo', async (_name, form, withPhoto) => {
    expect((await post(form, seller, withPhoto)).status).toBe(400);
    expect(await PartPiece.countDocuments()).toBe(0);
    expect(newPhotos()).toEqual([]);
  });

  it('is saved once when the same request is sent again', async () => {
    const clientRequestId = 'retry-12345678';
    const first = await post({ clientRequestId });
    const again = await post({ clientRequestId });
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.data._id).toBe(first.body.data._id);
    expect(newPhotos()).toHaveLength(1);
  });

  it('keeps salespeople to their own branch', async () => {
    expect((await post({ branch: String(second._id) })).status).toBe(403);
    const other = (await post({ branch: String(second._id) }, admin)).body.data;
    expect((await call('get', `/parts/pieces/${other._id}`, seller)).status).toBe(404);
    expect(await listed('', seller)).toEqual([]);
  });

  it('lets an admin put it up for sale at once', async () => {
    const res = await post({ branch: String(main._id), price: 80, newKindName: 'Return spring' }, admin);
    expect(res.body.data).toMatchObject({ state: 'for_sale', sellingPrice: 80, kind: { name: 'Return spring' } });
  });
});

describe('deciding', () => {
  it('needs an admin, a price and a kind', async () => {
    const piece = (await post()).body.data;
    expect((await decide(piece, { decision: 'for_sale', price: 50, newKindName: 'X' }, seller)).status).toBe(403);
    expect((await decide(piece, { decision: 'for_sale', price: 0, newKindName: 'X' })).status).toBe(400);
    expect((await decide(piece, { decision: 'for_sale', price: 50 })).status).toBe(400);
    expect((await decide(piece, { decision: 'rejected' })).status).toBe(400);
    // Nothing of the refused attempts was kept.
    expect(await PartKind.countDocuments()).toBe(0);
    expect(await stateOf(piece)).toBe('waiting');
  });

  it('counts once when two admins decide together', async () => {
    const piece = (await post()).body.data;
    const answers = await Promise.all([80, 120].map((price) => decide(piece, { decision: 'for_sale', price, newKindName: 'Spring' })));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect(await Stock.countDocuments({ unlistedPart: true })).toBe(1);
    expect(await PartKind.countDocuments()).toBe(1);
  });

  it('never sells a brake, steering or wheel part', async () => {
    const yes = (await post({ safety: 'yes' })).body.data;
    expect(yes.state).toBe('not_for_sale');
    const unsure = (await post({ safety: 'unsure' })).body.data;
    const price = { decision: 'for_sale', price: 50, newKindName: 'Lever' };
    expect((await decide(unsure, price)).status).toBe(400);
    expect((await decide(unsure, { ...price, safety: 'yes' })).status).toBe(400);
    expect((await decide(unsure, { ...price, safety: 'no' })).body.data.state).toBe('for_sale');

    const kind = await PartKind.create({ name: 'Brake arm', shape: 'lever', isSafetyPart: true });
    const third = (await post()).body.data;
    expect((await decide(third, { decision: 'for_sale', price: 50, kind: String(kind._id), safety: 'no' })).status).toBe(400);
  });

  it('stops selling an approved piece when the safety answer is corrected', async () => {
    const piece = await forSale();
    await call('patch', `/parts/pieces/${piece._id}`, admin, { safety: 'yes' });
    expect((await sell([{ product: piece.product }])).status).toBe(400);
    await call('patch', `/parts/pieces/${piece._id}`, admin, { safety: 'no' });
    expect((await sell([{ product: piece.product }])).status).toBe(201);
  });
});

describe('selling', () => {
  it('sells once, comes back on a refund, and sells again', async () => {
    const piece = await forSale();
    const sale = await sell([{ product: piece.product }], { amountPaid: 100 });
    expect(sale.body.data).toMatchObject({ status: 'completed', total: 100, items: [{ sku: 'U-0001', unlistedPart: true, unitPrice: 100 }] });
    expect(await stateOf(piece)).toBe('sold');
    expect([await listed('status=sold'), await listed('status=for_sale')]).toEqual([['U-0001'], []]);
    expect((await sell([{ product: piece.product }])).status).toBe(400);

    const refund = (order, disposition) => call('post', `/sales/${order._id}/refunds`, admin, {
      items: [{ itemId: order.items[0]._id, quantity: 1, disposition }], reason: 'Did not fit',
    });
    expect((await refund(sale.body.data, 'sellable')).status).toBe(201);
    expect(await listed('status=for_sale')).toEqual(['U-0001']);

    const again = await sell([{ product: piece.product }], { amountPaid: 100 });
    expect(again.status).toBe(201);
    await refund(again.body.data, 'discarded');
    expect(await stateOf(piece)).toBe('written_off');
    expect((await sell([{ product: piece.product }])).status).toBe(400);
  });

  it('is held by an open order and released by a void', async () => {
    const piece = await forSale();
    const order = (await sell([{ product: piece.product }])).body.data;
    expect(await stateOf(piece)).toBe('reserved');
    expect(await reconcile()).toEqual([]);
    expect((await call('post', `/parts/pieces/${piece._id}/write-off`, admin, { reason: 'Lost' })).status).toBe(400);
    expect((await call('post', `/sales/${order._id}/voids`, admin, { wholeOrder: true, reason: 'Changed mind' })).status).toBeLessThan(300);
    expect(await stateOf(piece)).toBe('for_sale');
  });

  it('goes to one of two people selling it at the same moment', async () => {
    const piece = await forSale();
    const sales = await Promise.all([1, 2].map(() => sell([{ product: piece.product }], { amountPaid: 100 })));
    expect(sales.map(({ status }) => status).sort()).toEqual([201, 400]);
    expect((await Stock.findOne({ product: piece.product })).quantity).toBe(0);
  });

  it('refuses two of it, another branch, and any discount from a salesperson', async () => {
    const piece = await forSale();
    const part = { product: piece.product };
    const other = { product: String(gasket._id) };
    const refused = async (...order) => expect((await sell(...order)).status).toBe(400);
    await refused([{ ...part, quantity: 2 }]);
    await refused([part, part]);
    await refused([part], { as: admin, branch: second });
    await refused([{ ...part, discount: 10 }]);
    await refused([part], { discount: 1 });
    await refused([part, { ...other, discount: 50 }], { discount: 51 });
    expect((await sell([part, other], { discount: 100 })).body.data.total).toBe(100);
  });

  it('lets an admin discount it', async () => {
    const piece = await forSale();
    expect((await sell([{ product: piece.product, discount: 30 }], { as: admin })).body.data.total).toBe(70);
  });
});

describe('keeping it out of the catalogue', () => {
  it('appears in no product, stock or public list, and takes no edit there', async () => {
    const piece = await forSale({ description: 'Zebra spring' });
    const stock = await Stock.findOne({ product: piece.product });
    for (const url of [
      '/products', '/products?search=zebra', '/products/search?q=zebra', '/products/sellable',
      '/stock', '/stock?search=zebra', '/stock/low-stock', `/stock/branch/${main._id}`, `/stock/branch/${main._id}/sellable`,
      '/public/products', '/public/products?search=zebra',
    ]) {
      const res = await call('get', url);
      expect([url, res.status]).toEqual([url, 200]);
      expect(res.text).not.toContain('Zebra');
      if (res.body.pagination && url.includes('zebra')) expect([url, res.body.pagination.total]).toEqual([url, 0]);
    }
    expect((await call('get', `/public/products/${piece.product}`)).status).toBe(404);

    const branch = String(main._id);
    for (const [method, url, body] of [
      ['put', `/products/${piece.product}`, { sellingPrice: 1 }], ['delete', `/products/${piece.product}`],
      ['patch', `/stock/${stock._id}/price`, { sellingPrice: 1 }],
      ['put', `/stock/${stock._id}/adjust`, { adjustment: 5, reason: 'x' }], ['put', `/stock/${stock._id}/restock`, { quantity: 5 }],
      ['post', '/stock/restock', { product: piece.product, branch, quantity: 5, costPrice: 1, sellingPrice: 1 }],
      ['post', '/stock/adjust', { product: piece.product, branch, adjustment: 5, reason: 'x' }],
      ['post', '/stock/transfers', { product: piece.product, fromBranch: branch, toBranch: String(second._id), quantity: 1 }],
    ]) {
      const res = await call(method, url, admin, body);
      expect([url, res.status, res.body.message]).toEqual([url, 400, expect.stringContaining('Parts not in list')]);
    }
    expect((await Stock.findById(stock._id)).toObject()).toMatchObject({ quantity: 1, sellingPrice: 100 });
  });
});

describe('what is known', () => {
  it('offers the likeliest kind of the same shape first', async () => {
    const bike = await MotorcycleModel.create({ make: 'Honda', model: 'Click' });
    await forSale({ description: 'Kickstand spring', measurements: { length: 120 }, tags: ['stand'] });
    const near = await forSale({ description: 'Thin coil', measurements: { length: 41 }, tags: ['clutch'], motorcycleModels: [String(bike._id)] }, 60);
    await forSale({ description: 'Flat plate', shape: 'plate' });
    const res = await call('post', '/parts/matches', seller, { shape: 'spring', text: 'clutch', measurements: { length: 40 }, motorcycleModels: [String(bike._id)] });
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({ _id: near.kind._id, pieceCount: 1, priceRange: { min: 60, max: 60 } });
    expect(res.body.data[0].photos).toHaveLength(1);
  });

  it('remembers what staff chose when an admin corrects it', async () => {
    const [wrong, right] = await PartKind.create([{ name: 'Wrong', shape: 'spring' }, { name: 'Right', shape: 'spring' }]);
    const piece = (await post({ staffKind: String(wrong._id), shownKinds: [String(wrong._id), String(right._id)] })).body.data;
    await decide(piece, { decision: 'for_sale', price: 50, kind: String(right._id) });
    const saved = await PartPiece.findById(piece._id);
    expect([saved.staffKind, saved.kind].map(String)).toEqual([wrong._id, right._id].map(String));
    expect(saved.shownKinds).toHaveLength(2);
  });

  it('keeps everything when duplicates are merged and the part is identified', async () => {
    const one = await forSale({ tags: ['clutch'] });
    const two = await forSale({ tags: ['coil'] }, 70);
    expect((await call('get', '/parts/kinds')).body.data.map(({ possibleDuplicate }) => Boolean(possibleDuplicate))).toEqual([true, true]);
    expect((await call('post', `/parts/kinds/${two.kind._id}/merge`, seller, { into: one.kind._id })).status).toBe(403);
    expect((await call('post', `/parts/kinds/${two.kind._id}/merge`, admin, { into: one.kind._id })).status).toBe(200);
    // The old id still answers, with the record that was kept.
    const kept = (await call('get', `/parts/kinds/${two.kind._id}`)).body.data;
    expect(kept).toMatchObject({ _id: one.kind._id, pieceCount: 2, priceRange: { min: 70, max: 100 } });
    expect(kept.tags.sort()).toEqual(['clutch', 'coil']);

    const link = (product) => call('patch', `/parts/kinds/${one.kind._id}`, admin, { product });
    expect((await link(one.product)).status).toBe(400);
    expect((await link(String(gasket._id))).status).toBe(200);
    expect((await call('post', '/parts/matches', seller, { shape: 'spring' })).body.data[0].product.name).toBe('Gasket');
    // Now that it is a known product, nobody has said it is not a brake part.
    const next = (await post({ staffKind: one.kind._id })).body.data;
    expect((await decide(next, { decision: 'for_sale', price: 50 })).status).toBe(400);
    expect((await decide(next, { decision: 'for_sale', price: 50, safety: 'no' })).status).toBe(200);
  });

  it('adds what a part fitted only once an admin confirms it', async () => {
    const bike = await MotorcycleModel.create({ make: 'Honda', model: 'Click' });
    const piece = await forSale();
    const noted = await call('post', `/parts/pieces/${piece._id}/fits`, seller, { text: 'Click 125', motorcycleModel: String(bike._id) });
    expect((await PartKind.findById(piece.kind._id)).motorcycleModels).toHaveLength(0);
    const confirm = (as) => call('post', `/parts/pieces/${piece._id}/fits/${noted.body.data.fits[0]._id}/confirm`, as);
    expect((await confirm(seller)).status).toBe(403);
    expect((await confirm(admin)).status).toBe(200);
    expect((await PartKind.findById(piece.kind._id)).motorcycleModels.map(String)).toEqual([String(bike._id)]);
  });
});

describe('money and history', () => {
  const report = async () => {
    const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
    return (await call('get', `/reports/sales?startDate=${today}&endDate=${today}`)).body.data;
  };

  it('leaves the sale out of profit until the cost is known', async () => {
    const piece = await forSale();
    await sell([{ product: piece.product }, { product: String(gasket._id) }], { amountPaid: 224, taxRate: 12 });
    let { totals, unlistedParts } = await report();
    // The gasket alone: 100 sold, 60 cost.
    expect(totals).toMatchObject({ net: 224, units: 2, vat: 24, profit: 40, profitUnknown: 100 });
    expect(unlistedParts).toMatchObject([{ name: 'Main', orders: 1, units: 1, net: 112, profit: 0, profitUnknown: 100 }]);

    await call('patch', `/parts/pieces/${piece._id}`, admin, { costPrice: 25 });
    ({ totals, unlistedParts } = await report());
    expect(totals).toMatchObject({ profit: 115, profitUnknown: 0 });
    expect(unlistedParts[0].profit).toBe(75);

    const order = await SalesOrder.findOne();
    await call('post', `/sales/${order._id}/refunds`, admin, { items: [{ itemId: String(order.items[0]._id), quantity: 1, disposition: 'sellable' }], reason: 'x' });
    ({ totals, unlistedParts } = await report());
    expect(totals).toMatchObject({ net: 112, profit: 40 });
    expect(unlistedParts[0]).toMatchObject({ units: 0, net: 0, profit: 0 });
  });

  it('nets to nothing when a part of unknown cost is refunded', async () => {
    const piece = await forSale();
    const order = (await sell([{ product: piece.product }], { amountPaid: 100 })).body.data;
    await call('post', `/sales/${order._id}/refunds`, admin, { items: [{ itemId: order.items[0]._id, quantity: 1, disposition: 'discarded' }], reason: 'x' });
    expect((await report()).totals).toMatchObject({ net: 0, profit: 0, profitUnknown: 0 });
  });

  it('records who sent, priced and wrote off a part, and nothing twice', async () => {
    const piece = await forSale();
    await call('patch', `/parts/pieces/${piece._id}`, admin, { price: 120 });
    expect((await Stock.findOne({ product: piece.product })).sellingPrice).toBe(120);
    await call('post', `/parts/pieces/${piece._id}/write-off`, admin, { reason: 'Broke in two' });
    const entries = await ActivityLog.find({ entity: 'PartPiece' }).sort({ createdAt: 1, _id: 1 });
    expect(entries.map(({ action, actor }) => [action, actor.name])).toEqual([
      ['created', 'Sales Person'], ['status_changed', 'Admin User'], ['price_changed', 'Admin User'], ['status_changed', 'Admin User'],
    ]);
    expect(entries[3].note).toBe('Broke in two');
    expect(await ActivityLog.countDocuments({ entity: { $in: ['Product', 'Stock'] } })).toBe(0);
  });
});
