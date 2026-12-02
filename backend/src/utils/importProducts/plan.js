import Category from '../../models/Category.js';
import Product from '../../models/Product.js';

const OBJECT_ID = /^[0-9a-f]{24}$/;
const SKU = /^[A-Z0-9-]+$/;
const LIMITS = { name: 200, brand: 100, productModel: 100, description: 2000 };

const list = (value, separator) =>
  value.split(separator).map((part) => part.trim()).filter(Boolean);

const flag = (value, fallback, problems, column) => {
  if (value === '') return fallback;
  if (value === 'true' || value === 'false') return value === 'true';
  problems.push(`${column} must be true or false, got "${value}"`);
  return fallback;
};

const price = (value, problems, column) => {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number) || number < 0) {
    problems.push(`${column} must be a number of 0 or more, got "${value}"`);
  }
  return number;
};

/**
 * Convert one CSV record (the server-export column layout) into a Product document.
 *
 * Applies by hand what the Product save hooks would, because `insertMany`
 * runs validation but not save middleware: a blank barcode is left absent so
 * the partial unique index ignores it, fitment ids are de-duplicated, and
 * exactly one image is primary. Display-only columns (`category`,
 * `category_code`, `motorcycleModels`, `image_count`, timestamps) are ignored.
 *
 * @param row - One parsed CSV record.
 * @returns The document, and every problem found. A non-empty `problems` means
 *   the document must not be written.
 */
export const rowToDoc = (row) => {
  const problems = [];
  const text = (column) => (row[column] ?? '').trim();
  const doc = {
    _id: text('_id'),
    sku: text('sku').toUpperCase(),
    name: text('name'),
    category: text('category_id'),
    costPrice: price(text('costPrice'), problems, 'costPrice'),
    sellingPrice: price(text('sellingPrice'), problems, 'sellingPrice'),
    isActive: flag(text('isActive'), true, problems, 'isActive'),
    isDiscontinued: flag(text('isDiscontinued'), false, problems, 'isDiscontinued'),
    tags: list(text('tags'), ';'),
    motorcycleModels: [...new Set(list(text('motorcycleModel_ids'), ';'))],
  };

  if (!OBJECT_ID.test(doc._id)) problems.push(`_id must be a 24-character hex ObjectId, got "${doc._id}"`);
  if (!SKU.test(doc.sku)) problems.push(`sku must be uppercase letters, digits and hyphens, got "${doc.sku}"`);
  if (!OBJECT_ID.test(doc.category)) problems.push(`category_id must be a 24-character hex ObjectId, got "${doc.category}"`);
  if (!doc.name) problems.push('name is required');
  for (const id of doc.motorcycleModels) {
    if (!OBJECT_ID.test(id)) problems.push(`motorcycleModel_ids has an invalid id "${id}"`);
  }

  for (const column of ['brand', 'productModel', 'description']) {
    if (text(column)) doc[column] = text(column);
  }
  for (const [column, max] of Object.entries(LIMITS)) {
    if ((doc[column] ?? '').length > max) problems.push(`${column} exceeds ${max} characters`);
  }
  if (text('barcode')) doc.barcode = text('barcode');

  const urls = list(text('all_images'), '|');
  const primary = urls.includes(text('primary_image')) ? text('primary_image') : urls[0];
  doc.images = urls.map((url) => ({ url, isPrimary: url === primary }));

  if (text('specifications')) {
    try {
      doc.specifications = JSON.parse(text('specifications'));
    } catch {
      problems.push('specifications is not valid JSON');
    }
  }
  return { doc, problems };
};

const duplicates = (values) => {
  const seen = new Set();
  return [...new Set(values.filter((value) => seen.has(value) || !seen.add(value)))];
};

const blank = (value) => value === undefined || value === null || String(value).trim() === '';

/**
 * Check every record against the target database and decide what to write.
 *
 * Read-only. Rows whose `_id` already exists are never overwritten: only a
 * field that is blank or zero in the database and filled in the file is set,
 * and each such update carries that condition in its filter so a value someone
 * entered after this plan was made is never clobbered. Everything that would
 * fail on write (a missing category, a SKU or barcode already held by another
 * product, a duplicate inside the file) is reported here, before any write.
 *
 * @param records - Parsed CSV records.
 * @returns `errors` (empty means the plan is safe to run), `warnings`, and the
 *   writes: `categories` to create, `inserts`, `updates`, `highestSku`.
 */
export const buildPlan = async (records) => {
  const errors = [];
  const warnings = [];
  const docs = [];
  records.forEach((row, index) => {
    const { doc, problems } = rowToDoc(row);
    problems.forEach((problem) => errors.push(`line ${index + 2} (${doc.sku || 'no sku'}): ${problem}`));
    docs.push({ doc, row, line: index + 2 });
  });
  if (errors.length) return { errors, warnings };

  for (const [column, values] of [
    ['_id', docs.map(({ doc }) => doc._id)],
    ['sku', docs.map(({ doc }) => doc.sku)],
    ['barcode', docs.map(({ doc }) => doc.barcode).filter(Boolean)],
  ]) {
    duplicates(values).forEach((value) => errors.push(`${column} "${value}" appears more than once in the file`));
  }
  if (errors.length) return { errors, warnings };

  const existing = new Map(
    (await Product.find({ _id: { $in: docs.map(({ doc }) => doc._id) } }).lean()).map((p) => [String(p._id), p])
  );
  const fresh = docs.filter(({ doc }) => !existing.has(doc._id));
  const known = docs.filter(({ doc }) => existing.has(doc._id));

  const categories = await planCategories(docs, errors, warnings);
  const updates = planUpdates(known, existing, warnings);
  await checkCollisions(fresh, updates, errors);

  for (const { doc, line } of fresh) {
    if (doc.sellingPrice === 0) warnings.push(`line ${line} (${doc.sku}): new product has a selling price of 0`);
  }

  const highestSku = Math.max(0, ...docs.map(({ doc }) => /^PROD-(\d+)$/.exec(doc.sku)?.[1] ?? 0).map(Number));
  return { errors, warnings, categories, inserts: fresh.map(({ doc }) => doc), updates, highestSku };
};

// A category missing by id is created from the file's name and code, unless that
// code (or name) already exists under another id, in which case rows are
// remapped onto it: creating a second copy would fail the unique index anyway.
const planCategories = async (docs, errors, warnings) => {
  const ids = [...new Set(docs.map(({ doc }) => doc.category))];
  const found = new Set((await Category.find({ _id: { $in: ids } }).select('_id').lean()).map((c) => String(c._id)));
  const toCreate = new Map();
  for (const { doc, row, line } of docs) {
    if (found.has(doc.category)) continue;
    const name = (row.category ?? '').trim();
    const code = (row.category_code ?? '').trim().toUpperCase();
    if (!name || !code) {
      errors.push(`line ${line} (${doc.sku}): category ${doc.category} does not exist and the row has no category name/code to create it`);
      continue;
    }
    const clash = await Category.findOne({ $or: [{ code }, { name }] }).select('_id code').lean();
    if (clash) {
      if (!toCreate.has(`remap:${doc.category}`)) {
        warnings.push(`category "${name}" exists as ${clash._id}, not ${doc.category}: rows remapped to it`);
        toCreate.set(`remap:${doc.category}`, null);
      }
      doc.category = String(clash._id);
      continue;
    }
    toCreate.set(doc.category, { _id: doc.category, name, code });
  }
  return [...toCreate.values()].filter(Boolean);
};

const planUpdates = (known, existing, warnings) => {
  const updates = [];
  for (const { doc, line } of known) {
    const current = existing.get(doc._id);
    if (current.sku !== doc.sku) warnings.push(`line ${line}: file sku ${doc.sku} differs from database sku ${current.sku}; database kept`);
    const set = {};
    const guard = { _id: doc._id };
    if (blank(current.barcode) && doc.barcode) {
      set.barcode = doc.barcode;
      guard.barcode = current.barcode === undefined ? { $exists: false } : current.barcode;
    }
    for (const field of ['costPrice', 'sellingPrice']) {
      if (current[field] === 0 && doc[field] > 0) {
        set[field] = doc[field];
        guard[field] = 0;
      }
    }
    if (Object.keys(set).length) updates.push({ sku: current.sku, filter: guard, set });
  }
  return updates;
};

const checkCollisions = async (fresh, updates, errors) => {
  const skus = fresh.map(({ doc }) => doc.sku);
  for (const hit of await Product.find({ sku: { $in: skus } }).select('sku').lean()) {
    errors.push(`sku ${hit.sku} already belongs to product ${hit._id}`);
  }
  const claims = [
    ...fresh.filter(({ doc }) => doc.barcode).map(({ doc }) => [doc.barcode, doc._id]),
    ...updates.filter((u) => u.set.barcode).map((u) => [u.set.barcode, u.filter._id]),
  ];
  const owners = await Product.find({ barcode: { $in: claims.map(([barcode]) => barcode) } }).select('barcode sku').lean();
  for (const owner of owners) {
    const [, claimant] = claims.find(([barcode]) => barcode === owner.barcode);
    if (String(owner._id) !== claimant) errors.push(`barcode ${owner.barcode} already belongs to ${owner.sku}`);
  }
};
