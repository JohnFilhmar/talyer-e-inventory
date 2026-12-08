import { escapeRegex } from './regex.js';
import { tokenize } from './queryTerms.js';

const MAX_WORDS = 8;

/**
 * Filter for a record search box: every word typed must appear in at least one
 * of the given fields, in any order and case.
 *
 * Words are split the way product search splits them, so letters and digits
 * typed together count separately: "juan0917" finds Juan's order by name and
 * phone. Matching every word, rather than the whole text as one substring, is
 * what lets "honda click" find make Honda, model Click. Conditions are plain
 * `{ $regex, $options }` objects, not RegExp instances, because some callers
 * build cache keys from `JSON.stringify(query)` and a RegExp serialises to `{}`.
 *
 * @param search - The search box text; anything but a non-blank string gives null.
 * @param fields - Document paths to search, e.g. `['customer.name', 'orderNumber']`.
 * @returns `{ $and: [...] }` to merge into the query, or null when there is nothing to search for.
 */
export const allWordsFilter = (search, fields) => {
  const words = [...new Set(tokenize(search))].slice(0, MAX_WORDS);
  if (!words.length) return null;
  return {
    $and: words.map((word) => {
      // A word of one or two characters must stand alone ("Supplier A"), or it
      // would match any field containing that letter. Standing alone means no
      // neighbour of the same kind, since a letter/digit switch already splits
      // words: the "i" of "125i" counts, the "a" of "Supplier B" does not exist.
      const kind = /^[0-9]+$/.test(word) ? '0-9' : 'a-z';
      const regex = word.length <= 2
        ? `(^|[^${kind}])${escapeRegex(word)}($|[^${kind}])`
        : escapeRegex(word);
      return { $or: fields.map((field) => ({ [field]: { $regex: regex, $options: 'i' } })) };
    }),
  };
};
