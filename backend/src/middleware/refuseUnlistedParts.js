import Product from '../models/Product.js';
import Stock from '../models/Stock.js';
import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/apiResponse.js';
import { asObjectId } from '../utils/narrowing.js';

/**
 * Keeps product and stock screens from changing a part that is not in the
 * catalogue. Its product and stock row exist only so it can be sold; its price,
 * count and details are changed on its own page, which records why.
 */
export const refuseUnlistedParts = asyncHandler(async (req, res, next) => {
  const ids = [req.params.id, req.body?.product, req.body?.productId].map(asObjectId).filter(Boolean);
  const hidden = { _id: { $in: ids }, unlistedPart: true };
  if (ids.length && ((await Product.exists(hidden)) || (await Stock.exists(hidden)))) {
    return ApiResponse.error(res, 400, 'This is a part that is not in the catalogue. Change it under Parts not in list');
  }
  return next();
});
