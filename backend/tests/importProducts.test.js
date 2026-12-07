import mongoose from 'mongoose';
import * as dbHandler from './setup/dbHandler.js';
import Category from '../src/models/Category.js';
import Counter from '../src/models/Counter.js';
import Product from '../src/models/Product.js';
import { parseCsv } from '../src/utils/importProducts/parseCsv.js';
import { makeLogger, parseArgs, resolveTarget } from '../src/utils/importProducts/cli.js';
import { checkTarget, importProducts } from '../src/utils/importProducts/index.js';

const id = () => new mongoose.Types.ObjectId().toString();
const quiet = makeLogger('silent');

const row = (overrides = {}) => ({
  _id: id(),
  sku: 'PROD-000900',
  name: 'Test Part',
  brand: '',
  productModel: '',
  category: '',
  category_code: '',
  category_id: '',
  costPrice: '10',
  sellingPrice: '20',
  barcode: '',
  description: '',
  motorcycleModels: '',
  motorcycleModel_ids: '',
  tags: '',
  specifications: '',
  primary_image: '',
  all_images: '',
  image_count: '0',
  isActive: 'true',
  isDiscontinued: 'false',
  createdAt: '',
  updatedAt: '',
  ...overrides,
});

describe('parseCsv', () => {
  it('reads quoted commas, doubled quotes, embedded newlines, a BOM and CRLF', () => {
    const text = '﻿a,b\r\n"x, y","say ""hi"""\r\n"line1\nline2",\r\n\r\n';
    expect(parseCsv(text)).toEqual({
      header: ['a', 'b'],
      records: [
        { a: 'x, y', b: 'say "hi"' },
        { a: 'line1\nline2', b: '' },
      ],
    });
  });

  it('pads short records and rejects long ones', () => {
    expect(parseCsv('a,b\n1').records).toEqual([{ a: '1', b: '' }]);
    expect(() => parseCsv('a\n1,2')).toThrow('has 2 fields, header has 1');
  });

  it('rejects an unterminated quote and an empty file', () => {
    expect(() => parseCsv('a\n"open')).toThrow('quoted field');
    expect(() => parseCsv('')).toThrow('empty');
  });
});

describe('parseArgs', () => {
  const base = ['--file', 'p.csv', '--target', 'env:X'];

  it('parses both flag styles and defaults the log level', () => {
    expect(parseArgs([...base, '--test'])).toMatchObject({ file: 'p.csv', target: 'env:X', test: true, logLevel: 'info' });
    expect(parseArgs(['--file=p.csv', '--target=mongodb://h/db?a=b', '--confirm', '--log-level=debug']))
      .toMatchObject({ target: 'mongodb://h/db?a=b', confirm: true, logLevel: 'debug' });
  });

  it('refuses to write without --confirm, and refuses --test with --confirm', () => {
    expect(() => parseArgs(base)).toThrow('--confirm');
    expect(() => parseArgs([...base, '--test', '--confirm'])).toThrow('mutually exclusive');
  });

  it('rejects unknown flags, missing values, missing required flags and bad levels', () => {
    expect(() => parseArgs([...base, '--tset'])).toThrow('Unknown argument: --tset');
    expect(() => parseArgs(['--file', '--target', 'x', '--test'])).toThrow('--file needs a value');
    expect(() => parseArgs(['--target', 'x', '--test'])).toThrow('--file is required');
    expect(() => parseArgs([...base, '--test', '--log-level', 'loud'])).toThrow('--log-level must be one of');
  });
});

describe('resolveTarget', () => {
  it('accepts a direct single-host URI and labels it without credentials', () => {
    const target = resolveTarget('mongodb://user:secret@127.0.0.1:27018/talyer-e-inventory?authSource=admin&directConnection=true');
    expect(target.database).toBe('talyer-e-inventory');
    expect(target.label).toBe('mongodb://127.0.0.1:27018/talyer-e-inventory');
    expect(target.label).not.toContain('secret');
  });

  it('reads env: targets and accepts replica set and srv URIs', () => {
    expect(resolveTarget('env:T', { T: 'mongodb://a:1,b:2/app' }).database).toBe('app');
    expect(resolveTarget('mongodb+srv://u:p@cluster.example.net/app').database).toBe('app');
    expect(() => resolveTarget('env:MISSING', {})).toThrow('not set');
  });

  it('rejects non-mongo schemes, missing or system databases, and single hosts without directConnection', () => {
    expect(() => resolveTarget('https://example.com/app')).toThrow('mongodb://');
    expect(() => resolveTarget('mongodb://h:27017/?directConnection=true')).toThrow('must name the database');
    expect(() => resolveTarget('mongodb://h:27017/admin?directConnection=true')).toThrow('system database');
    expect(() => resolveTarget('mongodb://h:27017/app')).toThrow('directConnection=true');
  });
});

describe('makeLogger', () => {
  it('drops messages below the chosen level', () => {
    const lines = [];
    const sink = { log: (l) => lines.push(l), warn: (l) => lines.push(l), error: (l) => lines.push(l) };
    const log = makeLogger('warn', sink);
    log.debug('d');
    log.info('i');
    log.warn('w');
    log.error('e');
    expect(lines).toEqual(['[warn] w', '[error] e']);
  });
});

describe('importProducts', () => {
  let category;

  beforeAll(async () => {
    await dbHandler.connect();
  });

  beforeEach(async () => {
    await Promise.all([Product.init(), Category.init()]);
    category = await Category.create({ name: 'Tire', code: 'TIRE' });
  });

  afterEach(async () => {
    await dbHandler.clearDatabase();
  });

  afterAll(async () => {
    await dbHandler.closeDatabase();
  });

  const run = (records, test = false) => importProducts({ records, test, log: quiet });

  it('rehearses every write under --test and leaves the database unchanged', async () => {
    const records = [
      row({ category_id: String(category._id) }),
      row({ sku: 'PROD-000901', category_id: id(), category: 'Uncategorized', category_code: 'UNCATEGORIZED' }),
    ];
    const result = await run(records, true);

    expect(result).toMatchObject({ ok: true, committed: false, counts: { categories: 1, inserts: 2 } });
    expect(await Product.countDocuments()).toBe(0);
    expect(await Category.countDocuments()).toBe(1);
    expect(await Counter.findById('product')).toBeNull();
  });

  it('commits inserts, creates the missing category, and raises the SKU counter', async () => {
    const uncategorized = id();
    const records = [
      row({ category_id: String(category._id), barcode: ' 4800000000017 ', tags: 'a; b', all_images: 'u1 | u2', primary_image: 'u2' }),
      row({ sku: 'PROD-000905', category_id: uncategorized, category: 'Uncategorized', category_code: 'UNCATEGORIZED' }),
    ];
    const result = await run(records);

    expect(result).toMatchObject({ ok: true, committed: true, counts: { categories: 1, inserts: 2 } });
    const first = await Product.findById(records[0]._id).lean();
    expect(first).toMatchObject({ barcode: '4800000000017', tags: ['a', 'b'], sellingPrice: 20 });
    expect(first.images.map((i) => [i.url, i.isPrimary])).toEqual([['u1', false], ['u2', true]]);
    expect(await Category.findById(uncategorized).lean()).toMatchObject({ name: 'Uncategorized', code: 'UNCATEGORIZED' });
    expect((await Counter.findById('product')).seq).toBe(905);

    const next = await Product.create({ name: 'Made in app', category: category._id, costPrice: 1, sellingPrice: 2 });
    expect(next.sku).toBe('PROD-000906');
  });

  it('inserts nothing when the same file is imported twice', async () => {
    const records = [row({ category_id: String(category._id) })];
    await run(records);
    const again = await run(records);

    expect(again).toMatchObject({ ok: true, committed: false, counts: { inserts: 0, updates: 0 } });
    expect(await Product.countDocuments()).toBe(1);
  });

  it('fills only blank fields on existing products and never overwrites a value', async () => {
    const existing = await Product.create({ sku: 'PROD-000001', name: 'Old', category: category._id, costPrice: 50, sellingPrice: 0 });
    const records = [row({
      _id: String(existing._id), sku: 'PROD-000001', name: 'Renamed in file', category_id: String(category._id),
      costPrice: '99', sellingPrice: '75', barcode: '4800000000024',
    })];
    const result = await run(records);

    expect(result.counts).toMatchObject({ inserts: 0, updates: 1 });
    const after = await Product.findById(existing._id).lean();
    expect(after).toMatchObject({ name: 'Old', costPrice: 50, sellingPrice: 75, barcode: '4800000000024' });
  });

  it('never lowers the SKU counter below a product created after the export', async () => {
    await Counter.create({ _id: 'product', seq: 950 });
    await run([row({ category_id: String(category._id) })]);
    expect((await Counter.findById('product')).seq).toBe(950);
  });

  it('remaps a missing category id onto an existing category with the same code', async () => {
    const records = [row({ category_id: id(), category: 'Tire', category_code: 'TIRE' })];
    const result = await run(records);

    expect(result.counts.categories).toBe(0);
    expect(String((await Product.findById(records[0]._id).lean()).category)).toBe(String(category._id));
  });

  it.each([
    ['a SKU already held by another product', async () => {
      await Product.create({ sku: 'PROD-000900', name: 'Taken', category: category._id, costPrice: 1, sellingPrice: 1 });
      return [row({ category_id: String(category._id) })];
    }, 'sku PROD-000900 already belongs'],
    ['a barcode already held by another product', async () => {
      await Product.create({ sku: 'PROD-000002', name: 'Owner', category: category._id, costPrice: 1, sellingPrice: 1, barcode: '111' });
      return [row({ category_id: String(category._id), barcode: '111' })];
    }, 'barcode 111 already belongs to PROD-000002'],
    ['a duplicate _id inside the file', async () => {
      const dup = row({ category_id: String(category._id) });
      return [dup, { ...dup, sku: 'PROD-000901' }];
    }, 'appears more than once'],
    ['an invalid row', async () => [row({ category_id: String(category._id), sellingPrice: 'free', sku: 'bad sku' })], 'line 2'],
    ['a missing category with no name to create it', async () => [row({ category_id: id() })], 'does not exist'],
  ])('rejects %s and writes nothing', async (_label, setup, message) => {
    const records = await setup();
    const before = await Product.countDocuments();
    const result = await run(records);

    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toContain(message);
    expect(await Product.countDocuments()).toBe(before);
  });
});

describe('checkTarget', () => {
  beforeAll(async () => {
    await dbHandler.connect();
  });

  afterAll(async () => {
    await dbHandler.closeDatabase();
  });

  it('accepts the application database on a replica set', async () => {
    await Promise.all([Product.init(), Category.init()]);
    await expect(checkTarget(mongoose.connection, 'test')).resolves.toBeUndefined();
  });

  it('rejects a database without the application collections', async () => {
    const other = mongoose.connection.useDb('not-talyer');
    await expect(checkTarget(other, 'not-talyer')).rejects.toThrow('no products collection');
  });

  it('rejects products without the unique indexes the duplicate checks rely on', async () => {
    const bare = mongoose.connection.useDb('no-indexes');
    await bare.db.createCollection('products');
    await bare.db.createCollection('categories');
    await expect(checkTarget(bare, 'no-indexes')).rejects.toThrow('unique sku or barcode index');
  });
});
