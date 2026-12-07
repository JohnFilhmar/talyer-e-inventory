import Product from '../models/Product.js';
import Stock from '../models/Stock.js';
import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/apiResponse.js';
import { USER_ROLES } from '../config/constants.js';

const MOTORCYCLE_MODEL_SELECT = 'make model yearFrom yearTo';

const primaryImage = (images = []) => (images.find((image) => image.isPrimary) ?? images[0])?.url ?? null;

const fitmentLabel = (m) =>
  [m.make, m.model, m.yearFrom && m.yearTo ? `${m.yearFrom}-${m.yearTo}` : m.yearFrom].filter(Boolean).join(' ');

/**
 * @desc    Find the active product a scanned code belongs to, shaped for the viewer's role
 * @route   GET /api/products/lookup?code=
 * @access  Private (staff)
 *
 * Built for the quick-scan panel: one exact match, barcode first, then SKU,
 * among active products only. The response is assembled field by field rather
 * than by stripping a document, so nothing reaches a non-admin by accident:
 * admins get cost price, margin and stock at every branch; everyone else gets
 * the selling price and the stock of their own branch only.
 */
export const lookupProduct = asyncHandler(async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  if (!code) return ApiResponse.error(res, 400, 'Scan or type a barcode or SKU');

  const select = 'sku name brand productModel barcode category sellingPrice costPrice images specifications motorcycleModels isActive';
  const find = (filter) =>
    Product.findOne({ ...filter, isActive: true })
      .select(select)
      .populate('category', 'name color')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT)
      .lean();

  let matchedBy = 'barcode';
  let product = await find({ barcode: code });
  if (!product) {
    matchedBy = 'sku';
    product = await find({ sku: code.toUpperCase() });
  }

  if (!product) {
    const archived = await Product.findOne({ $or: [{ barcode: code }, { sku: code.toUpperCase() }], isActive: false })
      .select('sku name')
      .lean();
    return ApiResponse.error(
      res,
      404,
      archived
        ? `${archived.sku} "${archived.name}" has this code but is archived`
        : `No active product has barcode or SKU "${code}"`
    );
  }

  const isAdmin = req.user.role === USER_ROLES.ADMIN;
  // Non-admins see their own branch only; without an assigned branch, no stock.
  const stockFilter = isAdmin ? { product: product._id } : { product: product._id, branch: req.user.branch ?? null };
  const stockRows = isAdmin || req.user.branch
    ? await Stock.find(stockFilter).populate('branch', 'name code').lean()
    : [];

  const branches = stockRows
    .map((row) => ({
      branchId: String(row.branch?._id ?? row.branch),
      branchName: row.branch?.name ?? 'Unknown branch',
      branchCode: row.branch?.code ?? '',
      quantity: row.quantity,
      reservedQuantity: row.reservedQuantity ?? 0,
      availableQuantity: row.quantity - (row.reservedQuantity ?? 0),
      reorderPoint: row.reorderPoint ?? 0,
      sellingPrice: row.sellingPrice,
      location: row.location ?? null,
      ...(isAdmin && { costPrice: row.costPrice }),
    }))
    .sort((a, b) => a.branchName.localeCompare(b.branchName));

  const data = {
    matchedBy,
    product: {
      _id: String(product._id),
      sku: product.sku,
      name: product.name,
      brand: product.brand ?? null,
      productModel: product.productModel ?? null,
      barcode: product.barcode ?? null,
      category: product.category ? { name: product.category.name, color: product.category.color ?? null } : null,
      image: primaryImage(product.images),
      sellingPrice: product.sellingPrice,
      specifications: product.specifications ?? {},
      fits: (product.motorcycleModels ?? []).map(fitmentLabel),
      ...(isAdmin && {
        costPrice: product.costPrice,
        profitMargin: product.costPrice
          ? Number((((product.sellingPrice - product.costPrice) / product.costPrice) * 100).toFixed(2))
          : 0,
      }),
    },
    stock: {
      scope: isAdmin ? 'all' : 'branch',
      totalAvailable: branches.reduce((sum, b) => sum + b.availableQuantity, 0),
      branches,
    },
  };

  return ApiResponse.success(res, 200, 'Product found', data);
});
