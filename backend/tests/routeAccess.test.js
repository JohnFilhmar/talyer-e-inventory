import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestMechanic, createTestSalesperson, createTestUser } from './setup/testHelpers.js';
import Branch from '../src/models/Branch.js';
import activityRoutes from '../src/routes/activityRoutes.js';
import branchRoutes from '../src/routes/branchRoutes.js';
import categoryRoutes from '../src/routes/categoryRoutes.js';
import motorcycleModelRoutes from '../src/routes/motorcycleModelRoutes.js';
import partRoutes from '../src/routes/partRoutes.js';
import productRoutes from '../src/routes/productRoutes.js';
import reportRoutes from '../src/routes/reportRoutes.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import serviceRoutes from '../src/routes/serviceRoutes.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import supplierRoutes from '../src/routes/supplierRoutes.js';
import userRoutes from '../src/routes/userRoutes.js';

// Every route of every signed-in router, tried by every role. The routes come
// from the routers themselves, so one added without a guard, or opened to a role
// it was not meant for, fails here until this list says it is intended.
const routers = {
  activity: activityRoutes,
  branches: branchRoutes,
  categories: categoryRoutes,
  'motorcycle-models': motorcycleModelRoutes,
  parts: partRoutes,
  products: productRoutes,
  reports: reportRoutes,
  sales: salesRoutes,
  services: serviceRoutes,
  stock: stockRoutes,
  suppliers: supplierRoutes,
  users: userRoutes,
};
const READ_BY_ANYONE = [
  'GET branches/', 'GET branches/:id', 'GET categories/', 'GET categories/:id', 'GET categories/:id/children',
  'GET motorcycle-models/', 'GET motorcycle-models/:id', 'GET motorcycle-models/makes',
];
const READ_PRODUCTS = ['GET products/', 'GET products/:id', 'GET products/lookup', 'GET products/search', 'GET products/sellable'];
const ALLOWED = {
  customer: READ_BY_ANYONE,
  mechanic: [
    ...READ_BY_ANYONE, ...READ_PRODUCTS, 'GET branches/:id/stats',
    'GET services/', 'GET services/:id', 'GET services/:id/invoice', 'GET services/my-jobs',
    'PUT services/:id/parts', 'PUT services/:id/status',
    // What the parts picker on their own job needs: their branch's parts and prices.
    'GET stock/branch/:branchId/sellable',
  ],
  salesperson: [
    ...READ_BY_ANYONE, ...READ_PRODUCTS, 'GET branches/:id/stats',
    'GET parts/kinds', 'GET parts/kinds/:id', 'GET parts/pieces', 'GET parts/pieces/:id',
    'POST parts/matches', 'POST parts/pieces', 'POST parts/pieces/:id/fits',
    'GET sales/', 'GET sales/:id', 'GET sales/:id/invoice', 'GET sales/branch/:branchId', 'GET sales/stats',
    'POST sales/', 'POST sales/:id/refunds', 'POST sales/:id/voids', 'PUT sales/:id/payment', 'PUT sales/:id/status',
    'GET services/', 'GET services/:id', 'GET services/:id/invoice', 'GET services/mechanics',
    'POST services/', 'PUT services/:id/assign', 'PUT services/:id/parts', 'PUT services/:id/payment', 'PUT services/:id/status',
    // Inventory is for admins. This is what New Sale needs, and all of it.
    'GET stock/branch/:branchId/sellable',
  ],
};

const routes = Object.entries(routers).flatMap(([base, router]) =>
  router.stack
    .filter((layer) => layer.route)
    .flatMap(({ route }) => Object.keys(route.methods).map((method) => ({ method, path: `${base}${route.path}` })))
);

const app = express();
app.use(express.json());
for (const [base, router] of Object.entries(routers)) app.use(`/api/${base}`, router);
app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const tokens = {};
let branchId;
const statusFor = async ({ method, path }, token) => {
  // The caller's own branch where the route names one, so only the role decides.
  const url = `/api/${path.replace(':branchId', branchId).replace('branches/:id', `branches/${branchId}`).replace(/:\w+/g, '507f1f77bcf86cd799439011')}`;
  const call = request(app)[method](url);
  return (await (token ? call.set('Authorization', `Bearer ${token}`) : call)).status;
};

beforeAll(async () => {
  await dbHandler.connect();
  const branch = await Branch.create({
    name: 'Main', code: 'MAIN',
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: 'm@branch.com' },
  });
  branchId = String(branch._id);
  tokens.admin = (await createTestAdmin()).token;
  tokens.salesperson = (await createTestSalesperson(branch._id)).token;
  tokens.mechanic = (await createTestMechanic(branch._id)).token;
  tokens.customer = (await createTestUser({ role: 'customer', email: 'c@example.com' })).token;
});
afterAll(() => dbHandler.closeDatabase());

describe('who can reach each API route', () => {
  it('turns away everyone who is not signed in', async () => {
    const open = [];
    for (const route of routes) if ((await statusFor(route)) !== 401) open.push(`${route.method} ${route.path}`);
    expect(open).toEqual([]);
    expect(routes.length).toBeGreaterThan(70);
  });

  it.each(Object.keys(ALLOWED))('lets a %s through only where intended', async (role) => {
    const reachable = [];
    for (const route of routes) {
      if ((await statusFor(route, tokens[role])) !== 403) reachable.push(`${route.method.toUpperCase()} ${route.path}`);
    }
    expect(reachable.sort()).toEqual([...ALLOWED[role]].sort());
  });

  it('gives a customer no staff details about a branch', async () => {
    const res = await request(app).get(`/api/branches/${branchId}`).set('Authorization', `Bearer ${tokens.customer}`);
    expect(res.status).toBe(200);
    expect(res.body.data.settings).toBeUndefined();
    expect(res.body.data.manager).toBeUndefined();
  });
});
