import { USER_ROLES } from '../config/constants.js';

const COST_KEYS = new Set(['costPrice', 'profitMargin']);

/**
 * Remove cost fields from a JSON-ready value, at any depth.
 *
 * @param value - A plain JSON value (objects, arrays, primitives).
 * @returns A copy without any `costPrice` or `profitMargin` key.
 */
export const stripCost = (value) => {
  if (Array.isArray(value)) return value.map(stripCost);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !COST_KEYS.has(key))
        .map(([key, inner]) => [key, stripCost(inner)])
    );
  }
  return value;
};

/**
 * Only admins may see what a product costs: strip cost from every response
 * this router sends to anyone else.
 *
 * Applied at the response, not per controller, because cost reaches a body by
 * many paths: whole product documents, their `profitMargin` virtual, stock rows,
 * and products populated inside stock rows. A per-route allow-list missed some
 * of those; this cannot. The body goes through JSON first, as `res.json` would,
 * so Mongoose documents and their virtuals are covered too. The role is read
 * when the response is sent, after `protect` has run, which is why this can be
 * mounted once at the top of a router whose routes authenticate individually.
 * Cached reads store the full document and are stripped per caller.
 */
export const hideCostFromNonAdmins = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (req.user?.role === USER_ROLES.ADMIN) return json(body);
    return json(stripCost(JSON.parse(JSON.stringify(body ?? null))));
  };
  next();
};
