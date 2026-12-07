import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin } from './setup/testHelpers.js';
import productRoutes from '../src/routes/productRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import { productNameKey } from '../src/utils/productName.js';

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
  category = await Category.create({ name: 'Tire', code: 'TIRE' });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const post = (body) =>
  request(app)
    .post('/api/products')
    .set('Authorization', `Bearer ${token}`)
    .send({ category: String(category._id), costPrice: 1, sellingPrice: 2, ...body });

describe('productNameKey', () => {
  it('ignores case, punctuation and size separators, and reads tubeless as tl', () => {
    expect(productNameKey('QUICK TUBELESS 130/70-12')).toBe(productNameKey('quick tl 130x70 12'));
    expect(productNameKey('Journey TL 70|80x14')).toBe(productNameKey('Journey TL 70/80-14'));
  });

  it('keeps names that differ in a size or a word apart', () => {
    expect(productNameKey('KRX TL 70/80-14')).not.toBe(productNameKey('KRX TT 70/80-14'));
    expect(productNameKey('Bearing 6200')).not.toBe(productNameKey('Bearing 6201'));
  });
});

describe('POST /api/products duplicate names', () => {
  // The production case: the import created PROD-001066, staff re-created it,
  // and stock went to one twin while they watched the other.
  it('refuses a second product under an existing name and names the twin', async () => {
    const existing = await Product.create({ name: 'QUICK TUBELESS 130/70-12', category: category._id, costPrice: 1, sellingPrice: 2 });
    const res = await post({ name: 'Quick TL 130/70-12' });

    expect(res.status).toBe(409);
    expect(res.body.errors[0]).toMatchObject({
      code: 'DUPLICATE_PRODUCT_NAME',
      productId: String(existing._id),
      sku: existing.sku,
      name: 'QUICK TUBELESS 130/70-12',
    });
    expect(await Product.countDocuments()).toBe(1);
  });

  it('matches separator variants', async () => {
    await Product.create({ name: 'Journey TL 70|80x14', category: category._id, costPrice: 1, sellingPrice: 2 });
    const res = await post({ name: 'Journey TL 70/80-14' });

    expect(res.status).toBe(409);
  });

  it('ignores archived products', async () => {
    await Product.create({ name: 'Journey TL 70|80x14', category: category._id, costPrice: 1, sellingPrice: 2, isActive: false });
    const res = await post({ name: 'Journey TL 70/80-14' });

    expect(res.status).toBe(201);
  });

  it('creates the twin when the caller confirms it is intended', async () => {
    await Product.create({ name: 'CDI UNIT', brand: 'OTAKA', category: category._id, costPrice: 1, sellingPrice: 2 });
    const res = await post({ name: 'CDI UNIT', brand: 'KYSK', allowDuplicateName: true });

    expect(res.status).toBe(201);
    expect(await Product.countDocuments({ name: 'CDI UNIT' })).toBe(2);
  });

  it('only accepts a literal true as confirmation', async () => {
    await Product.create({ name: 'CDI UNIT', category: category._id, costPrice: 1, sellingPrice: 2 });
    const res = await post({ name: 'CDI UNIT', allowDuplicateName: 'true' });

    expect(res.status).toBe(409);
  });

  it('creates products whose names genuinely differ', async () => {
    await Product.create({ name: 'KRX TT 70/80-14', category: category._id, costPrice: 1, sellingPrice: 2 });
    const res = await post({ name: 'KRX TL 70/80-14' });

    expect(res.status).toBe(201);
  });
});

describe('GET /api/products ordering', () => {
  it('returns same-named products in a stable order on every request', async () => {
    const first = await Product.create({ name: 'Twin', category: category._id, costPrice: 1, sellingPrice: 2 });
    const second = await Product.create({ name: 'Twin', category: category._id, costPrice: 1, sellingPrice: 2 });
    const ids = async () =>
      (await request(app).get('/api/products?sortBy=name&sortOrder=asc').set('Authorization', `Bearer ${token}`))
        .body.data.map((p) => p._id);

    const expected = [String(first._id), String(second._id)];
    for (let i = 0; i < 5; i += 1) expect(await ids()).toEqual(expected);
  });
});
