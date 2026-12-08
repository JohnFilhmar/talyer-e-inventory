import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin } from './setup/testHelpers.js';
import productRoutes from '../src/routes/productRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import MotorcycleModel from '../src/models/MotorcycleModel.js';

const app = express();
app.use(express.json());
app.use('/api/products', productRoutes);

let token;
let category;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  ({ token } = await createTestAdmin());
  category = await Category.create({ name: 'Bearing', code: 'BEARING' });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const make = (name, extra = {}) =>
  Product.create({ name, category: category._id, costPrice: 1, sellingPrice: 10, ...extra });

const names = (res) => res.body.data.map((p) => p.name);
const list = (qs) => request(app).get(`/api/products?${qs}`).set('Authorization', `Bearer ${token}`);
const pick = (qs) => request(app).get(`/api/products/search?${qs}`).set('Authorization', `Bearer ${token}`);

// The catalog from the bug report: searching "slv 6200" listed the SLV
// "Bearing 6200rs" sixth, behind other SLV bearings, because results were only
// sorted by date and "6200rs" is not the word "6200" to a text index.
const seedReport = async () => {
  await make('6005 2rs', { brand: 'SLV' });
  await make('Bearing 6004rs', { brand: 'SLV' });
  await make('Bearing 6300rs', { brand: 'SLV' });
  await make('Bearing 6200rs', { brand: 'SLV' });
  await make('Bearing 6200', { brand: 'JTEKT/Koyo' });
  await make('Brake Shoe', { brand: 'OTAKA' });
};

describe('forgiving spacing and typos', () => {
  const seedBearings = async () => {
    await make('Bearing 6301', { brand: 'TAKASAGO' });
    await make('Bearing 6301', { brand: 'KOYO' });
    await make('Bearing 6300', { brand: 'TAKASAGO' });
    await make('Brake Shoe', { brand: 'TAKASAGO' });
  };

  it('finds words typed without spaces, the reported case', async () => {
    await seedBearings();
    const res = await list('search=takasagobearing6301');

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ name: 'Bearing 6301', brand: 'TAKASAGO' });
  });

  it('corrects a typo to the catalog word', async () => {
    await seedBearings();
    const res = await list('search=takasgo%20bearng%206301');

    expect(res.body.data[0]).toMatchObject({ name: 'Bearing 6301', brand: 'TAKASAGO' });
  });

  it('still matches spacing differences inside codes', async () => {
    await make('Bearing 6301-ZZ', { brand: 'KOYO' });
    await make('Bearing 6302', { brand: 'KOYO' });
    const res = await pick('q=6301zz');

    expect(res.body.data[0].name).toBe('Bearing 6301-ZZ');
  });
});

describe('GET /api/products ranking', () => {
  it('lists the product matching every word first, by default, with no sort params', async () => {
    await seedReport();
    const res = await list('search=slv%206200');

    expect(res.status).toBe(200);
    expect(names(res)[0]).toBe('Bearing 6200rs');
    expect(names(res)).not.toContain('Brake Shoe');
    // Only the SLV bearing holds both words; products with just one of them are
    // left out because one product has them all.
    expect(res.body.pagination.total).toBe(1);
  });

  it('widens to any word only when no product holds every word', async () => {
    await seedReport();
    const res = await list('search=bearing%20qqqqqq');

    expect(res.status).toBe(200);
    expect(names(res)).toContain('Bearing 6200rs');
    expect(names(res)).not.toContain('Brake Shoe');
  });

  it('puts an exact name match before longer names containing it', async () => {
    await make('Bearing 6200rs', { brand: 'SLV' });
    await make('Bearing 6200 Koyo Original');
    await make('Bearing 6200');
    const res = await list('search=bearing%206200');

    expect(names(res)).toEqual(['Bearing 6200', 'Bearing 6200 Koyo Original', 'Bearing 6200rs']);
  });

  it('reverses the ranking for sortOrder=desc', async () => {
    await make('Bearing 6200rs', { brand: 'SLV' });
    await make('Bearing 6200 Koyo Original');
    await make('Bearing 6200');
    const res = await list('search=bearing%206200&sortBy=relevance&sortOrder=desc');

    expect(names(res).at(-1)).toBe('Bearing 6200');
  });

  it('sorts by an explicit field when one is chosen, still searching by relevance', async () => {
    await make('Bearing 6200rs', { brand: 'SLV', sellingPrice: 60 });
    await make('Bearing 6004rs', { brand: 'SLV', sellingPrice: 70 });
    await make('6005 2rs', { brand: 'SLV', sellingPrice: 100 });
    const res = await list('search=slv&sortBy=sellingPrice&sortOrder=desc');

    expect(names(res)).toEqual(['6005 2rs', 'Bearing 6004rs', 'Bearing 6200rs']);
  });

  it('falls back to name A to Z when there is no search', async () => {
    await make('Zeta');
    await make('Alpha');
    const res = await list('');

    expect(names(res)).toEqual(['Alpha', 'Zeta']);
  });

  it('keeps other filters and paginates ranked results', async () => {
    await seedReport();
    await make('Bearing 6200rs Archived', { brand: 'SLV', isActive: false });
    const first = await list('search=slv&active=true&limit=2&page=1');
    const second = await list('search=slv&active=true&limit=2&page=2');

    expect([...names(first), ...names(second)]).not.toContain('Bearing 6200rs Archived');
    expect(new Set([...names(first), ...names(second)]).size).toBe(4);
  });

  it('treats regex characters in the search as plain text', async () => {
    await make('Brake Pad (rear)');
    const res = await list('search=(rear)');

    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Brake Pad (rear)']);
  });
});

describe('GET /api/products/search ranking', () => {
  it('ranks before applying the limit, so the best match is never cut off', async () => {
    for (let i = 0; i < 12; i += 1) await make(`SLV Spare ${i}`, { brand: 'SLV' });
    await make('SLV', { brand: 'SLV' });
    const res = await pick('q=slv&limit=5');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(5);
    expect(res.body.data[0].name).toBe('SLV');
  });

  it('counts a word that names a motorcycle the product fits', async () => {
    const click = await MotorcycleModel.create({ make: 'Honda', model: 'Click 125i' });
    await make('Brake Pad Universal');
    await make('Brake Pad', { motorcycleModels: [click._id] });
    const res = await pick('q=click%20brake');

    // Both words hold only for the pad that fits a Click.
    expect(res.body.data.map((p) => p.name)).toEqual(['Brake Pad']);
  });
});
