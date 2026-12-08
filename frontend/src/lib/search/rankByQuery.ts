import { buildVocabulary, expandQueryTerms } from './queryTerms';

/** Texts of one item to search, most important (the name) first. */
export type SearchTexts = Array<string | null | undefined>;

const compactOf = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Prepared {
  terms: string[];
  phrase: string;
  compact: string;
}

function prepare(query: string, vocabulary: Set<string>): Prepared | null {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!phrase) return null;
  const expanded = expandQueryTerms(phrase, vocabulary);
  const meaningful = expanded.filter((term) => term.length > 1);
  return {
    terms: meaningful.length ? meaningful : expanded.length ? expanded : [phrase],
    phrase,
    compact: compactOf(phrase),
  };
}

// Number of terms found, whether the whole query matched spacing aside, and a
// score: 100 per term plus word-boundary and name bonuses, and the same
// phrase bonuses as the server (exact 1000, leading 300, phrase 200, compact 200).
function scoreOf(texts: SearchTexts, q: Prepared) {
  const name = (texts[0] ?? '').toLowerCase();
  const hay = texts.filter(Boolean).join(' ').toLowerCase();
  const compactHit = q.compact.length >= 4 && compactOf(hay).includes(q.compact);
  let found = 0;
  let score = 0;
  for (const term of q.terms) {
    if (!hay.includes(term)) continue;
    found += 1;
    const e = escape(term);
    score += 100;
    if (new RegExp(`(^|[^a-z0-9])${e}($|[^a-z0-9])`).test(hay)) score += 20;
    if (new RegExp(`(^|[^a-z0-9])${e}`).test(hay)) score += 10;
    if (name.includes(term)) score += 5;
  }
  if (name === q.phrase || texts.some((t) => (t ?? '').toLowerCase() === q.phrase)) score += 1000;
  if (name.startsWith(q.phrase)) score += 300;
  if (hay.includes(q.phrase)) score += 200;
  if (compactHit) score += 200;
  return { all: found === q.terms.length || compactHit, any: found > 0 || compactHit, score };
}

/**
 * Filter and order items by how well they match a search, the way the server's
 * product search does: words run together and typos are forgiven against the
 * items' own words, items holding every word are kept when any do (otherwise
 * items holding any word), and the best match comes first, ties going to the
 * shorter name and then to the original order.
 *
 * @param items - What to search; returned unchanged when the query is blank.
 * @param query - The search box text.
 * @param textsOf - The searchable texts of an item, its name first.
 * @returns The matching items, best first.
 */
export function rankByQuery<T>(items: T[], query: string, textsOf: (item: T) => SearchTexts): T[] {
  const vocabulary = buildVocabulary(items.flatMap(textsOf));
  const q = prepare(query, vocabulary);
  if (!q) return items;
  const scored = items.map((item, index) => ({ item, index, texts: textsOf(item), ...scoreOf(textsOf(item), q) }));
  const anyAll = scored.some((s) => s.all);
  return scored
    .filter((s) => (anyAll ? s.all : s.any))
    .sort((a, b) =>
      b.score - a.score ||
      (a.texts[0] ?? '').length - (b.texts[0] ?? '').length ||
      a.index - b.index
    )
    .map((s) => s.item);
}

/**
 * Whether one item matches a search: every word (after the same spacing and
 * typo forgiveness), or the whole query spacing aside. For lists whose order
 * must not change, such as grouped combobox options.
 *
 * @param texts - The item's searchable texts.
 * @param query - The search box text; a blank query matches everything.
 * @param vocabulary - Words of the whole list (buildVocabulary), so typos can be corrected.
 * @returns True when the item should be shown.
 */
export function matchesQuery(texts: SearchTexts, query: string, vocabulary: Set<string>): boolean {
  const q = prepare(query, vocabulary);
  return q === null || scoreOf(texts, q).all;
}
