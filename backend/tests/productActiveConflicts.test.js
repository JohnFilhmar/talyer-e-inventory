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
  await Product.init();
  ({ token } = await createTestAdmin());
  category = await Category.create({ name: 'Bearing', code: 'BEARING' });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const make = (fields) =>
  Product.create({ category: category._id, costPrice: 1, sellingPrice: 2, ...fields });
const auth = (req) => req.set('Authorization', `Bearer ${token}`);
const create = (body) => auth(request(app).post('/api/products')).send({ category: String(category._id), costPrice: 1, sellingPrice: 2, ...body });
const restore = (id) => auth(request(app).patch(`/api/products/${id}/restore`));
const update = (id, body) => auth(request(app).put(`/api/products/${id}`)).send(body);

describe('archived products never conflict', () => {
  it('lets a new product reuse an archived product\'s SKU, barcode and name', async () => {
    await make({ sku: 'SLK-40', barcode: 'SLK40', name: 'Slick 4T 800ml', isActive: false, isDiscontinued: true });
    const res = await create({ sku: 'SLK-40', barcode: 'SLK40', name: 'Slick 4T 800ml' });

    expect(res.status).toBe(201);
    expect(await Product.countDocuments({ sku: 'SLK-40' })).toBe(2);
  });

  it('lets an archived product be edited to a barcode an active product holds', async () => {
    await make({ name: 'Live', barcode: 'SHARED01' });
    const archived = await make({ name: 'Old', isActive: false, isDiscontinued: true });
    const res = await update(archived._id, { barcode: 'SHARED01' });

    expect(res.status).toBe(200);
  });

  it('still refuses an active product\'s SKU on create, naming the holder', async () => {
    await make({ sku: 'SLK-40', name: 'Slick 4T 800ml' });
    const res = await create({ sku: 'SLK-40', name: 'Something else' });

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('SKU "SLK-40" is already used by active product SLK-40 "Slick 4T 800ml"');
  });
});

describe('restoring an archived product', () => {
  it('is refused while an active product holds its SKU, barcode or name, listing each', async () => {
    const archived = await make({ sku: 'PROD-000367', barcode: 'QT130', name: 'QUICK TUBELESS 130/70-12', isActive: false, isDiscontinued: true });
    const active = await make({ sku: 'PROD-000367', barcode: 'QT130', name: 'Quick TL 130/70-12' });
    const res = await restore(archived._id);

    expect(res.status).toBe(409);
    expect(res.body.errors.map((e) => e.field).sort()).toEqual(['barcode', 'name', 'sku']);
    expect(res.body.errors[0]).toMatchObject({ productId: String(active._id), sku: 'PROD-000367' });
    expect(res.body.message).toMatch(/^Cannot restore this product: SKU "PROD-000367" is already used by active product/);
    expect((await Product.findById(archived._id).lean()).isActive).toBe(false);
  });

  it('succeeds when nothing active clashes', async () => {
    const archived = await make({ name: 'Unique Part', barcode: 'UNIQ01', isActive: false, isDiscontinued: true });
    const res = await restore(archived._id);

    expect(res.status).toBe(200);
    expect((await Product.findById(archived._id).lean()).isActive).toBe(true);
  });

  it('applies the same rule when the edit form sets the status back to active', async () => {
    const archived = await make({ name: 'Bearing 6200', isActive: false, isDiscontinued: true });
    await make({ name: 'BEARING 6200' });
    const res = await update(archived._id, { isActive: true, isDiscontinued: false });

    expect(res.status).toBe(409);
    expect(res.body.message).toContain('Cannot set this product back to active: name "Bearing 6200"');
  });

  it('checks the values the edit would save, not the stored ones', async () => {
    const archived = await make({ name: 'Bearing 6200', isActive: false, isDiscontinued: true });
    await make({ name: 'BEARING 6200' });
    const res = await update(archived._id, { isActive: true, name: 'Bearing 6200 SKF' });

    expect(res.status).toBe(200);
  });
});
