import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin } from './setup/testHelpers.js';
import productRoutes from '../src/routes/productRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';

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
  category = await Category.create({ name: 'Lubricants', code: 'LUBRICANTS' });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const create = (specifications, name = 'Castrol Activ 4T') =>
  request(app)
    .post('/api/products')
    .set('Authorization', `Bearer ${token}`)
    .send({ name, category: String(category._id), costPrice: 1, sellingPrice: 2, specifications });

const update = (id, specifications) =>
  request(app)
    .put(`/api/products/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ specifications });

describe('product specifications', () => {
  it('stores volume with its unit, plus size, viscosity and measurement units', async () => {
    const res = await create({
      volume: 800, volumeUnit: 'ml', viscosity: '10W-40', size: '110/70-17',
      weight: 15, weightUnit: 'g', dimensions: { length: 62 }, dimensionsUnit: 'mm',
    });

    expect(res.status).toBe(201);
    const saved = (await Product.findById(res.body.data._id).lean()).specifications;
    expect(saved).toMatchObject({
      volume: 800, volumeUnit: 'ml', viscosity: '10W-40', size: '110/70-17',
      weight: 15, weightUnit: 'g', dimensionsUnit: 'mm',
    });
  });

  it.each([
    [{ volume: 1, volumeUnit: 'litre' }, 'volumeUnit'],
    [{ weight: 1, weightUnit: 'lb' }, 'weightUnit'],
    [{ dimensionsUnit: 'ft' }, 'dimensionsUnit'],
    [{ volume: -1, volumeUnit: 'L' }, 'volume'],
    [{ viscosity: 'x'.repeat(31) }, 'viscosity'],
  ])('answers 400 for %j', async (specifications, field) => {
    const res = await create(specifications);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(field);
  });

  it('clears a unit the edit form sends as an empty string', async () => {
    const product = await Product.create({
      name: 'Shell Advance AX7', category: category._id, costPrice: 1, sellingPrice: 2,
      specifications: { volume: 1, volumeUnit: 'L' },
    });
    const res = await update(product._id, { volume: 1, volumeUnit: '', size: '' });

    expect(res.status).toBe(200);
    const saved = (await Product.findById(product._id).lean()).specifications;
    expect(saved.volume).toBe(1);
    expect(saved.volumeUnit).toBeUndefined();
  });

  it('keeps reading products saved before units existed', async () => {
    const product = await Product.create({
      name: 'Old Part', category: category._id, costPrice: 1, sellingPrice: 2,
      specifications: { weight: 2 },
    });

    expect((await Product.findById(product._id).lean()).specifications).toMatchObject({ weight: 2 });
  });
});
