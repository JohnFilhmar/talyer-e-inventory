import { expandQueryTerms, tokenize } from '../src/utils/queryTerms.js';

const vocabulary = new Set(['takasago', 'bearing', 'brake', 'shoe', 'journey', 'tubeless', 'slv', 'bear', 'ring', 'honda', 'click']);
const expand = (q) => expandQueryTerms(q, vocabulary);

describe('tokenize', () => {
  it('splits on punctuation and between letters and digits', () => {
    expect(tokenize('Bearing6301-2RS')).toEqual(['bearing', '6301', '2', 'rs']);
    expect(tokenize('  110/70x17 ')).toEqual(['110', '70', 'x', '17']);
    expect(tokenize(['not', 'a', 'string'])).toEqual([]);
  });
});

describe('expandQueryTerms', () => {
  it('reads words run together, the reported case', () => {
    expect(expand('takasagobearing6301')).toEqual({ terms: ['takasago', 'bearing', '6301'], changed: true });
  });

  it('prefers the fewest known words when splitting', () => {
    // "bearing" beats "bear" + "ring".
    expect(expand('slvbearing').terms).toEqual(['slv', 'bearing']);
  });

  it('corrects a typo to the nearest known word', () => {
    expect(expand('bearng 6301')).toEqual({ terms: ['bearing', '6301'], changed: true });
    expect(expand('jurney tubelss').terms).toEqual(['journey', 'tubeless']);
  });

  it('keeps known words, numbers and half-typed words unchanged', () => {
    expect(expand('brake shoe')).toEqual({ terms: ['brake', 'shoe'], changed: false });
    expect(expand('beari').terms).toEqual(['beari']);
    expect(expand('6200').terms).toEqual(['6200']);
  });

  it('leaves short or unexplained tokens as typed', () => {
    expect(expand('xq zzzzzzzz').terms).toEqual(['xq', 'zzzzzzzz']);
  });
});
