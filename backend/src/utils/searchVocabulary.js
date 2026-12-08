import Product from '../models/Product.js';
import MotorcycleModel from '../models/MotorcycleModel.js';
import { tokenize } from './queryTerms.js';

const TTL_MS = 5 * 60 * 1000;
let cached = null;

/**
 * The words product searches are interpreted against: every word in product
 * names, brands and product models, and in motorcycle makes and models.
 *
 * Built from the database and kept in memory for five minutes, so typing does
 * not rescan the catalog on every keystroke; a word added since is picked up
 * at the next rebuild. Only letter words of two characters or more are kept,
 * since numbers never need splitting or correcting.
 *
 * @returns A Set of lowercase words.
 */
// ponytail: per-process cache with a fixed TTL; move to Redis or invalidate on
// product writes if several backend replicas ever disagree visibly.
export const getProductVocabulary = async () => {
  // Tests build a different catalog for every case, so a cached word list would
  // leak from one into the next.
  const ttl = process.env.NODE_ENV === 'test' ? 0 : TTL_MS;
  if (cached && Date.now() - cached.at < ttl) return cached.words;
  const [products, bikes] = await Promise.all([
    Product.find({}).select('name brand productModel').lean(),
    MotorcycleModel.find({}).select('make model').lean(),
  ]);
  const words = new Set();
  for (const doc of [...products, ...bikes]) {
    for (const text of [doc.name, doc.brand, doc.productModel, doc.make, doc.model]) {
      for (const token of tokenize(text)) if (token.length >= 2 && !/^[0-9]+$/.test(token)) words.add(token);
    }
  }
  cached = { words, at: Date.now() };
  return words;
};

/** Forget the cached vocabulary, so the next search rebuilds it (tests). */
export const clearProductVocabulary = () => {
  cached = null;
};
