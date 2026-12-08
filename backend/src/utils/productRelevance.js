import MotorcycleModel from '../models/MotorcycleModel.js';
import Product from '../models/Product.js';
import { escapeRegex } from './regex.js';
import { expandQueryTerms } from './queryTerms.js';
import { getProductVocabulary } from './searchVocabulary.js';

const FIELDS = ['name', 'brand', 'productModel', 'sku', 'barcode'];
// Separators removed for the spacing-blind comparison: "takasagobearing6301"
// against "TAKASAGO Bearing 6301", or "6301zz" against "6301-ZZ".
const SEPARATORS = [' ', '-', '/', '.', ',', '(', ')', '_'];
// A term counts as starting (or being) a word when the character before (and
// after) it is not a letter or digit. `\b` would not do: it treats the "rs" in
// "6200rs" as part of the same word, so "6200" would never start one.
const BEFORE = '(^|[^a-z0-9])';
const AFTER = '($|[^a-z0-9])';

const text = (path) => ({ $toLower: { $ifNull: [path, ''] } });
const matches = (input, regex) => ({ $regexMatch: { input, regex } });
const bonus = (condition, points) => ({ $cond: [condition, points, 0] });

/**
 * Build the match filter and relevance score for a product search.
 *
 * The query is first read against the catalog's own words (utils/queryTerms.js):
 * words run together are split and typos corrected, so "takasagobearing6301"
 * and "bearng 6301" search for "takasago bearing 6301" and "bearing 6301".
 * One-character pieces ("x" in "110/70x17") are left out of matching, since
 * they would match nearly everything, but still count through the phrase and
 * the spacing-blind comparison, which adds 200 when the query with separators
 * removed appears in the product's text with separators removed.
 *
 * Every word is matched on its own against name, brand, productModel, SKU and
 * barcode, and against the motorcycles a product fits, so "slv 6200" finds the
 * SLV bearing named "Bearing 6200rs" even though neither field holds the whole
 * phrase. Which products qualify is decided by rankedProductIds (every word if
 * any product has them all, else any word); the score decides the order.
 * Each matched word is worth 100, so matching more words always wins, plus 20
 * for a whole-word hit, 10 for a word-start hit and 5 when the hit is in the
 * name. The whole query adds 1000 for an exact name, SKU or barcode, 300 when
 * the name starts with it and 200 when it appears as a phrase.
 *
 * @param query - The search text; must contain at least one non-space character.
 * @returns `matchAll` (products holding every term, or the whole query spacing
 *   aside), `match` (products holding any term) and `score` (an aggregation expression).
 */
export const buildRelevanceSearch = async (query) => {
  const phrase = String(query).trim().toLowerCase().replace(/\s+/g, ' ');
  const { terms: expanded } = expandQueryTerms(phrase, await getProductVocabulary());
  const meaningful = expanded.filter((term) => term.length > 1);
  const terms = meaningful.length ? meaningful : expanded.length ? expanded : [phrase];
  const compact = phrase.replace(/[^a-z0-9]/g, '');
  const patterns = terms.map((term) => new RegExp(escapeRegex(term), 'i'));

  const bikes = await MotorcycleModel.find({
    $or: patterns.flatMap((pattern) => [{ make: pattern }, { model: pattern }, { code: pattern }]),
  }).select('make model code').lean();
  const bikesFor = patterns.map((pattern) =>
    bikes.filter((b) => [b.make, b.model, b.code].some((v) => pattern.test(v ?? ''))).map((b) => b._id)
  );

  const hay = { $concat: FIELDS.flatMap((field, i) => (i ? [' ', text(`$${field}`)] : [text(`$${field}`)])) };
  const compactHay = SEPARATORS.reduce((input, find) => ({ $replaceAll: { input, find, replacement: '' } }), hay);
  const compactHit = compact.length >= 4 ? matches(compactHay, escapeRegex(compact)) : false;

  // One clause per term: the term in a product field, or a motorcycle it names
  // that the product fits.
  const termClauses = patterns.map((pattern, i) => ({
    $or: [
      ...FIELDS.map((field) => ({ [field]: pattern })),
      ...(bikesFor[i].length ? [{ motorcycleModels: { $in: bikesFor[i] } }] : []),
    ],
  }));
  const compactClause = compactHit ? [{ $expr: compactHit }] : [];
  // Products holding every term (or the whole query, spacing aside); and, as a
  // fallback for when none do, products holding any term.
  const matchAll = { $or: [{ $and: termClauses }, ...compactClause] };
  const match = { $or: [...termClauses, ...compactClause] };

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
  const score = { $add: [...termScores, bonus(exact, 1000), bonus(matches(name, `^${p}`), 300), bonus(matches(hay, p), 200), bonus(compactHit, 200)] };

  return { matchAll, match, score };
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
  const { matchAll, match, score } = await buildRelevanceSearch(query);
  // aggregate() does not cast like find() does: string ids in a category or
  // motorcycle filter would silently match nothing without this. The filter's
  // own conditions sit beside the search under $and, so neither replaces the other.
  const cast = (search) => Product.find().cast(Product, { $and: [filter, search] });
  // Results hold every word when any product does, so "CHN-001" is not padded
  // with every other "-001"; only a query nothing fully matches (a typo the
  // vocabulary could not fix, a half-typed word) widens to any word.
  const whereAll = cast(matchAll);
  const where = (await Product.countDocuments(whereAll)) > 0 ? whereAll : cast(match);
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
