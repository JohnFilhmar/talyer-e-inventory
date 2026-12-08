import { describe, expect, it } from 'vitest';
import { buildVocabulary, expandQueryTerms, tokenize } from './queryTerms';
import { matchesQuery, rankByQuery } from './rankByQuery';

interface Item {
  name: string;
  brand: string;
}

const items: Item[] = [
  { name: 'Bearing 6300', brand: 'TAKASAGO' },
  { name: 'Bearing 6301', brand: 'KOYO' },
  { name: 'Brake Shoe', brand: 'TAKASAGO' },
  { name: 'Bearing 6301', brand: 'TAKASAGO' },
];
const texts = (item: Item) => [item.name, item.brand];
const labels = (list: Item[]) => list.map((i) => `${i.brand} ${i.name}`);

describe('queryTerms (client copy of the server rules)', () => {
  const vocabulary = buildVocabulary(['TAKASAGO Bearing', 'Journey Tubeless', 'Brake Shoe']);

  it('tokenizes like the server', () => {
    expect(tokenize('Bearing6301-2RS')).toEqual(['bearing', '6301', '2', 'rs']);
  });

  it('splits run-together words and corrects typos', () => {
    expect(expandQueryTerms('takasagobearing6301', vocabulary)).toEqual(['takasago', 'bearing', '6301']);
    expect(expandQueryTerms('jurney tubelss', vocabulary)).toEqual(['journey', 'tubeless']);
    expect(expandQueryTerms('beari', vocabulary)).toEqual(['beari']);
  });
});

describe('rankByQuery', () => {
  it('finds words typed without spaces, best match first', () => {
    expect(labels(rankByQuery(items, 'takasagobearing6301', texts))[0]).toBe('TAKASAGO Bearing 6301');
  });

  it('keeps only items holding every word when any do, typos forgiven', () => {
    expect(labels(rankByQuery(items, 'takasgo bearng', texts))).toEqual(['TAKASAGO Bearing 6300', 'TAKASAGO Bearing 6301']);
  });

  it('widens to any word when nothing holds them all', () => {
    expect(rankByQuery(items, 'brake qqqqqq', texts).map((i) => i.name)).toEqual(['Brake Shoe']);
  });

  it('returns the list unchanged for a blank query', () => {
    expect(rankByQuery(items, '  ', texts)).toBe(items);
  });
});

describe('matchesQuery', () => {
  const vocabulary = buildVocabulary(items.flatMap(texts));

  it('needs every word, forgiving spacing and typos', () => {
    expect(matchesQuery(['Bearing 6301', 'TAKASAGO'], 'takasagobearing', vocabulary)).toBe(true);
    expect(matchesQuery(['Brake Shoe', 'TAKASAGO'], 'takasago bearng', vocabulary)).toBe(false);
    expect(matchesQuery(['Brake Shoe'], '', vocabulary)).toBe(true);
  });
});
