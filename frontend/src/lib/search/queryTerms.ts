/**
 * Client copy of backend/src/utils/queryTerms.js, for searches that run on the
 * device (the New Sale picker works offline). Keep the two in step: the same
 * text has to find the same things whether the server or the browser searches.
 */

const MAX_TERMS = 12;

/**
 * Split text into lowercase search tokens, breaking on anything that is not a
 * letter or digit and on every switch between letters and digits.
 *
 * @param text - Any value; non-strings read as ''.
 * @returns The tokens, in order: "Bearing6301-2RS" gives bearing, 6301, 2, rs.
 */
export function tokenize(text: unknown): string[] {
  return typeof text === 'string' ? text.toLowerCase().match(/[a-z]+|[0-9]+/g) ?? [] : [];
}

/**
 * The letter words in some texts, for interpreting a query against them.
 *
 * @param texts - Texts to take words from.
 * @returns Lowercase words of two letters or more.
 */
export function buildVocabulary(texts: Iterable<string | null | undefined>): Set<string> {
  const words = new Set<string>();
  for (const text of texts) {
    for (const token of tokenize(text)) {
      if (token.length >= 2 && !/^[0-9]+$/.test(token)) words.add(token);
    }
  }
  return words;
}

function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
      best = Math.min(best, cur[j]);
    }
    if (best > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
}

function segment(chunk: string, vocabulary: Set<string>): string[] | null {
  const best: Array<string[] | null> = Array(chunk.length + 1).fill(null);
  best[0] = [];
  for (let end = 3; end <= chunk.length; end += 1) {
    for (let start = 0; start <= end - 3; start += 1) {
      const word = chunk.slice(start, end);
      const before = best[start];
      const current = best[end];
      if (before && vocabulary.has(word) && (!current || before.length + 1 < current.length)) {
        best[end] = [...before, word];
      }
    }
  }
  return best[chunk.length];
}

function nearestWord(word: string, vocabulary: Set<string>): string | null {
  const limit = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (limit === 0) return null;
  let found: string | null = null;
  let bestDistance = limit + 1;
  for (const candidate of vocabulary) {
    if (candidate.length < 3) continue;
    const distance = editDistance(word, candidate, limit);
    if (distance < bestDistance || (distance === bestDistance && found !== null && candidate < found)) {
      found = candidate;
      bestDistance = distance;
    }
  }
  return bestDistance <= limit ? found : null;
}

function isPrefixOfWord(piece: string, vocabulary: Set<string>): boolean {
  for (const word of vocabulary) if (word.startsWith(piece)) return true;
  return false;
}

/**
 * Turn what was typed into search terms, forgiving spacing and typos.
 *
 * A token is kept when it is a number, a known word or the start of one;
 * otherwise it is split into known words ("takasagobearing" → takasago,
 * bearing), or replaced by the closest known word within one edit, two for
 * words of eight letters or more ("bearng" → bearing), or kept as typed.
 *
 * @param query - The search box text.
 * @param vocabulary - Words occurring in what is being searched (see buildVocabulary).
 * @returns Unique terms, at most twelve.
 */
export function expandQueryTerms(query: string, vocabulary: Set<string>): string[] {
  const terms: string[] = [];
  for (const token of tokenize(query)) {
    if (/^[0-9]+$/.test(token) || vocabulary.has(token) || isPrefixOfWord(token, vocabulary)) {
      terms.push(token);
      continue;
    }
    const pieces = segment(token, vocabulary);
    if (pieces && pieces.length > 1) {
      terms.push(...pieces);
      continue;
    }
    terms.push(nearestWord(token, vocabulary) ?? token);
  }
  return [...new Set(terms)].slice(0, MAX_TERMS);
}
