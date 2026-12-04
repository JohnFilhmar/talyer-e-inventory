import 'dotenv/config';
import { readFile } from 'fs/promises';
import path from 'path';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';

import Category from '../../models/Category.js';
import Counter from '../../models/Counter.js';
import Product from '../../models/Product.js';
import { highestSuffix } from '../sequence.js';
import { makeLogger, parseArgs, resolveTarget } from './cli.js';
import { parseCsv } from './parseCsv.js';
import { buildPlan } from './plan.js';

export const REQUIRED_COLUMNS = ['_id', 'sku', 'name', 'category_id', 'costPrice', 'sellingPrice'];

/**
 * Import product records into the connected database as one transaction.
 *
 * Every check in `buildPlan` runs first and any error stops the run before a
 * write. The writes then run inside a transaction, so the database ends up with
 * all of them or none. With `test` the transaction is aborted after every write
 * has succeeded: unique indexes, schema validation and the update guards are
 * all exercised against the real data, and nothing is kept. Re-running a
 * committed file inserts nothing, because rows are keyed by `_id`.
 *
 * @param options.records - Parsed CSV records in the server-export layout.
 * @param options.test - Roll back instead of committing.
 * @param options.log - Logger from `makeLogger`.
 * @returns `ok` false with the `errors` when checks fail; otherwise the counts
 *   written (or rehearsed) and whether they were committed.
 * @throws {Error} When a write fails mid-transaction; nothing is kept in that case.
 */
export const importProducts = async ({ records, test, log }) => {
  const plan = await buildPlan(records);
  plan.warnings.forEach((warning) => log.warn(warning));
  if (plan.errors.length) {
    plan.errors.forEach((error) => log.error(error));
    log.error(`${plan.errors.length} problem(s) found. Nothing was written.`);
    return { ok: false, errors: plan.errors };
  }

  const { categories, inserts, updates } = plan;
  const counts = { categories: categories.length, inserts: inserts.length, updates: updates.length };
  log.info(`Plan: create ${counts.categories} categor(ies), insert ${counts.inserts} product(s), fill blanks on ${counts.updates}.`);
  updates.forEach((u) => log.debug(`fill ${u.sku}: ${JSON.stringify(u.set)}`));
  if (!counts.categories && !counts.inserts && !counts.updates) {
    log.info('Nothing to do: every row is already in the database.');
    return { ok: true, committed: false, counts };
  }

  // Taken before the transaction: in a rehearsal the new SKUs are invisible
  // outside it, and products created after the export may sit above the file.
  const seq = Math.max(plan.highestSku, await highestSuffix(Product, 'sku', 'PROD-'));
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    if (counts.categories) await Category.insertMany(categories, { session });
    if (counts.inserts) await Product.insertMany(inserts, { session, ordered: true });
    for (const update of updates) {
      const result = await Product.updateOne(update.filter, { $set: update.set }, { session });
      if (result.matchedCount !== 1) throw new Error(`${update.sku} was edited after the plan was made`);
    }
    // $max only ever raises the counter: lowering it would re-issue SKUs.
    if (seq > 0) await Counter.updateOne({ _id: 'product' }, { $max: { seq } }, { upsert: true, session });

    const landed = await Product.countDocuments({ _id: { $in: inserts.map((doc) => doc._id) } }, { session });
    if (landed !== counts.inserts) throw new Error(`expected ${counts.inserts} inserted products, found ${landed}`);

    if (test) {
      await session.abortTransaction();
      log.info('TEST RUN passed: every write succeeded inside the transaction and was rolled back. Nothing was saved.');
    } else {
      await session.commitTransaction();
      log.info(`Committed. Product SKU counter is at least ${seq}.`);
    }
    return { ok: true, committed: !test, counts };
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
};

/**
 * Confirm the connected database is the application's, on a replica set, with
 * the unique SKU and barcode indexes the import's duplicate checks rely on.
 *
 * The CLI connects with `autoIndex: false`, so it never builds indexes on the
 * target: an index build racing the import transaction aborts it, and schema
 * changes belong to the application's own startup, not to a data import.
 *
 * @param connection - An open mongoose connection.
 * @param database - The database name the target URI named.
 * @throws {Error} When the server is not a replica set member (transactions
 *   would be rejected), the products/categories collections are missing, or
 *   products lacks a unique index on `sku` or on `barcode`.
 */
export const checkTarget = async (connection, database) => {
  const hello = await connection.db.admin().command({ hello: 1 });
  if (!hello.setName) throw new Error('Target is not a replica set member, so it cannot run the import transaction');
  const names = (await connection.db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  for (const required of ['products', 'categories']) {
    if (!names.includes(required)) throw new Error(`Database "${database}" has no ${required} collection; wrong target?`);
  }
  const indexes = await connection.db.collection('products').indexes();
  // Any unique index on each key: they cover active products only since
  // `migrate:product-indexes`, and all products before it.
  const hasSku = indexes.some((index) => index.unique && index.key.sku === 1);
  const hasBarcode = indexes.some((index) => index.unique && index.key.barcode === 1);
  if (!hasSku || !hasBarcode) {
    throw new Error('products is missing its unique sku or barcode index; start the backend once to build them');
  }
};

const USAGE = `Import products from a CSV in the server-export layout.

  node src/utils/importProducts/index.js --file <csv> --target <uri|env:VAR> --test
  node src/utils/importProducts/index.js --file <csv> --target <uri|env:VAR> --confirm

  --file        CSV path (columns: ${REQUIRED_COLUMNS.join(', ')}, ...)
  --target      mongodb:// URI naming the database, or env:VAR to read it from VAR.
                A single host needs directConnection=true.
  --test        run every check and rehearse the writes in a rolled-back transaction
  --confirm     run every check, then commit
  --log-level   silent | error | warn | info (default) | debug`;

const isEntryPoint = () => {
  const invoked = process.argv[1];
  return Boolean(invoked) && import.meta.url === pathToFileURL(path.resolve(invoked)).href;
};

// Importing this module must do nothing; everything below runs only as the entry point.
if (isEntryPoint()) {
  const run = async () => {
    let options;
    let target;
    try {
      options = parseArgs(process.argv.slice(2));
      if (options.help) {
        console.log(USAGE);
        return 0;
      }
      target = resolveTarget(options.target);
    } catch (error) {
      console.error(`${error.message}\n\n${USAGE}`);
      return 2;
    }

    const log = makeLogger(options.logLevel);
    log.info(`Target: ${target.label}`);
    log.info(`Mode: ${options.test ? 'TEST (rehearse, then roll back)' : 'COMMIT'}`);
    try {
      const { header, records } = parseCsv(await readFile(path.resolve(options.file), 'utf8'));
      const missing = REQUIRED_COLUMNS.filter((column) => !header.includes(column));
      if (missing.length) throw new Error(`CSV is missing column(s): ${missing.join(', ')}`);
      log.info(`File: ${options.file} (${records.length} rows)`);

      await mongoose.connect(target.uri, { serverSelectionTimeoutMS: 15000, autoIndex: false, autoCreate: false });
      await checkTarget(mongoose.connection, target.database);
      const result = await importProducts({ records, test: options.test, log });
      return result.ok ? 0 : 1;
    } catch (error) {
      log.error(`Import failed, nothing was saved: ${error.message}`);
      return 1;
    } finally {
      await mongoose.disconnect();
    }
  };

  run().then((code) => process.exit(code));
}
