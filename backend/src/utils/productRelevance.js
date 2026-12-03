import MotorcycleModel from '../models/MotorcycleModel.js';
import Product from '../models/Product.js';
import { escapeRegex } from './regex.js';

const FIELDS = ['name', 'brand', 'productModel', 'sku', 'barcode'];
const MAX_TERMS = 8;
// A term counts as starting (or being) a word when the character before (and
// after) it is not a letter or digit. `\b` would not do: it treats the "rs" in
// "6200rs" as part of the same word, so "6200" would never start one.
const BEFORE = '(^|[^a-z0-9])';
const AFTER = '($|[^a-z0-9])';

/**
 * Split a search query into the lowercase words that are matched one by one.
 *
 * @param query - The raw search box text.
 * @returns Unique non-empty words, at most eight, in the order typed.
 */
export const searchTerms = (query) =>
  [...new Set(String(query).toLowerCase().split(/\s+/).filter(Boolean))].slice(0, MAX_TERMS);

const text = (path) => ({ $toLower: { $ifNull: [path, ''] } });
const matches = (input, regex) => ({ $regexMatch: { input, regex } });
const bonus = (condition, points) => ({ $cond: [condition, points, 0] });

/**
 * Build the match filter and relevance score for a product search.
 *
 * Every word is matched on its own against name, brand, productModel, SKU and
 * barcode, and against the motorcycles a product fits, so "slv 6200" finds the
 * SLV bearing named "Bearing 6200rs" even though neither field holds the whole
 * phrase. A product matching any word is included; the score decides the order.
 * Each matched word is worth 100, so matching more words always wins, plus 20
 * for a whole-word hit, 10 for a word-start hit and 5 when the hit is in the
 * name. The whole query adds 1000 for an exact name, SKU or barcode, 300 when
 * the name starts with it and 200 when it appears as a phrase.
 *
 * @param query - The search text; must contain at least one non-space character.
 * @returns `match` (a filter with one `$or`) and `score` (an aggregation expression).
 */
export const buildRelevanceSearch = async (query) => {
  const phrase = String(query).trim().toLowerCase().replace(/\s+/g, ' ');
  const terms = searchTerms(phrase);
  const patterns = terms.map((term) => new RegExp(escapeRegex(term), 'i'));

  const bikes = await MotorcycleModel.find({
    $or: patterns.flatMap((pattern) => [{ make: pattern }, { model: pattern }, { code: pattern }]),
  }).select('make model code').lean();
  const bikesFor = patterns.map((pattern) =>
    bikes.filter((b) => [b.make, b.model, b.code].some((v) => pattern.test(v ?? ''))).map((b) => b._id)
  );

  const allBikes = bikes.map((b) => b._id);
  const match = {
    $or: [
      ...patterns.flatMap((pattern) => FIELDS.map((field) => ({ [field]: pattern }))),
      ...(allBikes.length ? [{ motorcycleModels: { $in: allBikes } }] : []),
    ],
  };

  const hay = { $concat: FIELDS.flatMap((field, i) => (i ? [' ', text(`$${field}`)] : [text(`$${field}`)])) };
  const name = text('$name');
  const termScores = terms.map((term, i) => {
    const e = escapeRegex(term);
    const fitsBike = bikesFor[i].length
      ? { $gt: [{ $size: { $setIntersection: [{ $ifNull: ['$motorcycleModels', []] }, bikesFor[i]] } }, 0] }
      : false;
    return {
      $cond: [
        { $or: [matches(hay, e), fitsBike] },
        { $add: [100, bonus(matches(hay, `${BEFORE}${e}${AFTER}`), 20), bonus(matches(hay, `${BEFORE}${e}`), 10), bonus(matches(name, e), 5)] },
        0,
      ],
    };
  });
  const p = escapeRegex(phrase);
  const exact = { $or: [{ $eq: [name, phrase] }, { $eq: [text('$sku'), phrase] }, { $eq: [text('$barcode'), phrase] }] };
  const score = { $add: [...termScores, bonus(exact, 1000), bonus(matches(name, `^${p}`), 300), bonus(matches(hay, p), 200)] };

  return { match, score };
};

/**
 * Return one page of product ids matching a search, ordered by relevance.
 *
 * Only ids are returned so callers keep loading products with `find()` and
 * `populate()`, which keeps hydrated documents and their virtuals.
 *
 * @param options.query - The search text.
 * @param options.filter - Other conditions every result must meet (category, isActive...).
 * @param options.sortField - `relevance`, or a product field to sort by first,
 *   with relevance breaking ties.
 * @param options.ascending - For `relevance`, true puts the best match first.
 * @param options.skip - Results to skip.
 * @param options.limit - Maximum ids to return.
 * @returns Ordered ids, and `total`, the number of matching products.
 */
export const rankedProductIds = async ({ query, filter = {}, sortField = 'relevance', ascending = true, skip = 0, limit }) => {
  const { match, score } = await buildRelevanceSearch(query);
  // aggregate() does not cast like find() does: string ids in a category or
  // motorcycle filter would silently match nothing without this.
  const where = Product.find().cast(Product, { ...filter, ...match });
  const dir = ascending ? 1 : -1;
  const sort = sortField === 'relevance'
    ? { _relevance: -dir, _nameLength: dir, name: dir, _id: dir }
    : { [sortField]: dir, _relevance: -1, _id: 1 };

  const [rows, total] = await Promise.all([
    Product.aggregate([
      { $match: where },
      { $addFields: { _relevance: score, _nameLength: { $strLenCP: { $ifNull: ['$name', ''] } } } },
      { $sort: sort },
      { $skip: skip },
      ...(limit ? [{ $limit: limit }] : []),
      { $project: { _id: 1 } },
    ]),
    Product.countDocuments(where),
  ]);
  return { ids: rows.map((row) => row._id), total };
};
