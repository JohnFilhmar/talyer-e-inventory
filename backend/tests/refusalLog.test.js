import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { body } from 'express-validator';
import logger from '../src/utils/logger.js';
import ApiResponse from '../src/utils/apiResponse.js';
import validate from '../src/middleware/validate.js';

// A refusal (4xx) used to reach the logs as a bare status code, so "why was my
// product not saved?" could only be guessed at. These pin the reason being
// logged, and the submitted values never being.
const app = express();
app.use(express.json());
app.post('/conflict', (req, res) =>
  ApiResponse.error(res, 409, 'A product named "Bearing 6301" already exists (PROD-000001)', [
    { code: 'DUPLICATE_PRODUCT_NAME', field: 'name', productId: 'abc', sku: 'PROD-000001' },
  ])
);
app.post(
  '/login',
  [body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')],
  validate,
  (req, res) => ApiResponse.success(res, 200, 'ok')
);

let warn;
beforeEach(() => {
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('refusal logging', () => {
  it('logs a refusal with its reason, code and field', async () => {
    await request(app).post('/conflict').send({});

    expect(warn).toHaveBeenCalledTimes(1);
    const [entry, msg] = warn.mock.calls[0];
    expect(msg).toBe('request refused');
    expect(entry).toMatchObject({ status: 409, reason: expect.stringContaining('already exists') });
    expect(entry.errors).toEqual([{ field: 'name', code: 'DUPLICATE_PRODUCT_NAME', message: undefined }]);
  });

  it('logs failed validation rules once, never the submitted value', async () => {
    await request(app).post('/login').send({ password: 'abc' });

    expect(warn).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warn.mock.calls[0][0]);
    expect(logged).toContain('Password must be at least 6 characters');
    expect(logged).not.toContain('abc');
  });

  it('logs nothing extra for a success', async () => {
    await request(app).post('/login').send({ password: 'long enough' });
    expect(warn).not.toHaveBeenCalled();
  });
});
