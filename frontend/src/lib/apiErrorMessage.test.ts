import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from './apiErrorMessage';

const rejected = (data: unknown) => Object.assign(new Error('Request failed with status code 400'), { response: { status: 400, data } });

describe('apiErrorMessage', () => {
  it('shows the server message instead of the axios status text', () => {
    // The reported case: the product form showed only the status text.
    expect(apiErrorMessage(rejected({ message: 'Barcode already assigned to Other (PROD-000001)' })))
      .toBe('Barcode already assigned to Other (PROD-000001)');
  });

  it('replaces "Validation failed" with what each field needs', () => {
    const error = rejected({
      message: 'Validation failed',
      errors: [
        { field: 'barcode', message: 'Barcode cannot exceed 20 characters' },
        { field: 'name', message: 'Product name is required' },
      ],
    });

    expect(apiErrorMessage(error)).toBe('Barcode cannot exceed 20 characters Product name is required');
  });

  it('keeps a specific message even when errors carry no text', () => {
    const error = rejected({ message: 'A product named "X" already exists (PROD-1)', errors: [{ code: 'DUPLICATE_PRODUCT_NAME' }] });

    expect(apiErrorMessage(error)).toBe('A product named "X" already exists (PROD-1)');
  });

  it('falls back to the error message, then to the fallback', () => {
    expect(apiErrorMessage(new Error('Network Error'))).toBe('Network Error');
    expect(apiErrorMessage({ response: { data: {} } }, 'fallback')).toBe('fallback');
    expect(apiErrorMessage(undefined, 'fallback')).toBe('fallback');
  });

  it('reads plain objects shaped like an axios error', () => {
    expect(apiErrorMessage({ response: { status: 409, data: { message: 'Insufficient stock' } } })).toBe('Insufficient stock');
  });
});
