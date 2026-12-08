import { allWordsFilter } from '../src/utils/textSearch.js';

// Evaluates the generated filter against a plain record, the way Mongo would
// for these $and/$or/$regex shapes.
const matches = (filter, record) =>
  filter.$and.every(({ $or }) =>
    $or.some((cond) => {
      const [[field, { $regex, $options }]] = Object.entries(cond);
      const value = field.split('.').reduce((v, key) => v?.[key], record);
      return typeof value === 'string' && new RegExp($regex, $options).test(value);
    })
  );

describe('allWordsFilter', () => {
  const fields = ['customer.name', 'customer.phone', 'orderNumber'];

  it('needs every word, each in any field, in any order', () => {
    const order = { orderNumber: 'SO-2026-000123', customer: { name: 'Juan Dela Cruz', phone: '09171234567' } };

    expect(matches(allWordsFilter('juan 0917', fields), order)).toBe(true);
    expect(matches(allWordsFilter('cruz juan', fields), order)).toBe(true);
    expect(matches(allWordsFilter('juan 0918', fields), order)).toBe(false);
  });

  it('splits letters and digits typed together', () => {
    const order = { orderNumber: 'SO-1', customer: { name: 'Juan', phone: '0917' } };

    expect(matches(allWordsFilter('juan0917', fields), order)).toBe(true);
  });

  it('finds make and model together', () => {
    const bike = ['make', 'model'];

    expect(matches(allWordsFilter('honda click', bike), { make: 'Honda', model: 'Click 125i' })).toBe(true);
    expect(matches(allWordsFilter('honda click', bike), { make: 'Yamaha', model: 'Click 125i' })).toBe(false);
  });

  it('makes a one or two character word stand alone', () => {
    const names = ['name'];

    expect(matches(allWordsFilter('supplier a', names), { name: 'Supplier A' })).toBe(true);
    expect(matches(allWordsFilter('supplier a', names), { name: 'Supplier B' })).toBe(false);
    expect(matches(allWordsFilter('125i', names), { name: 'Click 125i' })).toBe(true);
  });

  it('treats regex characters as text and builds string patterns', () => {
    const filter = allWordsFilter('(rear) .*', ['name']);

    expect(JSON.stringify(filter)).toContain('"$regex":"rear"');
    expect(allWordsFilter('  ', ['name'])).toBeNull();
    expect(allWordsFilter(['array'], ['name'])).toBeNull();
  });
});
