import Product from '../models/Product.js';

/**
 * Reduce a product name to the form two spellings of the same item share.
 *
 * Case, punctuation and size separators are ignored and "tubeless" reads as
 * "tl", so "QUICK TUBELESS 130/70-12" and "quick tl 130x70 12" give one key,
 * as do "Journey TL 70|80x14" and "Journey TL 70/80-14".
 *
 * @param name - A product name; null or undefined reads as ''.
 * @returns The comparison key, words joined by single spaces.
 */
export const productNameKey = (name) =>
  String(name ?? '')
    .toLowerCase()
    .replace(/tubeless/g, 'tl')
    .replace(/(?<=\d)\s*[x×]\s*(?=\d)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Find an existing product whose name has the same key as `name`.
 *
 * Archived products count too: restoring one beside its re-created twin would
 * bring back the same confusion.
 *
 * @param name - The name about to be saved.
 * @returns `{ _id, sku, name }` of the first match, or null when the key is empty or unused.
 */
export const findSameNamedProduct = async (name) => {
  const key = productNameKey(name);
  if (!key) return null;
  // ponytail: scans every product name (about 1,400 today). Store the key in an
  // indexed field if the catalog grows into the tens of thousands.
  const products = await Product.find({}).select('sku name').lean();
  return products.find((product) => productNameKey(product.name) === key) ?? null;
};
