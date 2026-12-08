const MAX_TERMS = 12;

/**
 * Split text into lowercase search tokens.
 *
 * Anything that is not a letter or digit separates tokens, and so does every
 * switch between letters and digits, so "Bearing6301-2RS" gives
 * ["bearing", "6301", "2", "rs"].
 *
 * @param text - Any value; non-strings read as ''.
 * @returns The tokens, in order.
 */
export const tokenize = (text) =>
  typeof text === 'string' ? text.toLowerCase().match(/[a-z]+|[0-9]+/g) ?? [] : [];

const editDistance = (a, b, limit) => {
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
};

// The fewest vocabulary words that spell `chunk` exactly, each at least three
// letters long; null when it cannot be covered.
const segment = (chunk, vocabulary) => {
  const best = Array(chunk.length + 1).fill(null);
  best[0] = [];
  for (let end = 3; end <= chunk.length; end += 1) {
    for (let start = 0; start <= end - 3; start += 1) {
      const word = chunk.slice(start, end);
      if (best[start] && vocabulary.has(word) && (!best[end] || best[start].length + 1 < best[end].length)) {
        best[end] = [...best[start], word];
      }
    }
  }
  return best[chunk.length];
};

// Closest vocabulary word within the typo budget, or null.
const nearestWord = (word, vocabulary) => {
  const limit = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (limit === 0) return null;
  let found = null;
  let bestDistance = limit + 1;
  for (const candidate of vocabulary) {
    if (candidate.length < 3) continue;
    const distance = editDistance(word, candidate, limit);
    if (distance < bestDistance || (distance === bestDistance && found && candidate < found)) {
      found = candidate;
      bestDistance = distance;
    }
  }
  return bestDistance <= limit ? found : null;
};

const isPrefixOfWord = (piece, vocabulary) => {
  for (const word of vocabulary) if (word.startsWith(piece)) return true;
  return false;
};

/**
 * Turn what was typed into the terms to search for, forgiving spacing and typos.
 *
 * Each token from {@link tokenize} is kept when it is a number, a known word or
 * the start of one (so a half-typed word still matches). Otherwise it is split
 * into known words when it is several run together ("takasagobearing" →
 * "takasago", "bearing"), and failing that replaced by the closest known word
 * within one edit, or two for words of eight letters or more ("bearng" →
 * "bearing"). A token none of that explains is kept as typed.
 *
 * @param query - The search box text.
 * @param vocabulary - Words that occur in the searchable records, lowercase.
 * @returns `terms` (unique, at most twelve) and `changed`, true when any token
 *   was split or corrected.
 */
export const expandQueryTerms = (query, vocabulary) => {
  const terms = [];
  let changed = false;
  for (const token of tokenize(query)) {
    if (/^[0-9]+$/.test(token) || vocabulary.has(token) || isPrefixOfWord(token, vocabulary)) {
      terms.push(token);
      continue;
    }
    const pieces = segment(token, vocabulary);
    if (pieces && pieces.length > 1) {
      terms.push(...pieces);
      changed = true;
      continue;
    }
    const corrected = nearestWord(token, vocabulary);
    if (corrected) {
      terms.push(corrected);
      changed = true;
      continue;
    }
    terms.push(token);
  }
  return { terms: [...new Set(terms)].slice(0, MAX_TERMS), changed };
};
