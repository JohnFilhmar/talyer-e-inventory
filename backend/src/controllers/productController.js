import Product from '../models/Product.js';
import logger from '../utils/logger.js';
import Category from '../models/Category.js';
import { sendCompressedList } from '../utils/sendCompressed.js';
import MotorcycleModel from '../models/MotorcycleModel.js';
import asyncHandler from '../utils/asyncHandler.js';
import { transactional } from '../utils/transaction.js';
import ApiResponse from '../utils/apiResponse.js';
import CacheUtil from '../utils/cache.js';
import { escapeRegex } from '../utils/regex.js';
import { asObjectId, asEnum } from '../utils/narrowing.js';
import { pickFields } from '../utils/pickFields.js';
import { parseMotorcycleModelFilter } from '../utils/productSearch.js';
import { rankedProductIds } from '../utils/productRelevance.js';
import { findSameNamedProduct } from '../utils/productName.js';
import { conflictMessage, findActiveConflicts } from '../utils/productConflicts.js';
import { CACHE_TTL, PAGINATION, USER_ROLES } from '../config/constants.js';

/**
 * The sort fields `GET /api/products` accepts.
 *
 * Exported because the route's `enumRule` and the controller both need it and
 * two copies would drift, the same arrangement `STOCK_SORT_FIELDS` uses.
 * Matches `ProductListParams` in `frontend/src/types/product.ts`. `relevance`
 * ranks by how closely a product matches `search` (best first when ascending)
 * and falls back to `name` when there is no search.
 */
export const PRODUCT_SORT_FIELDS = [
  'relevance',
  'name',
  'sellingPrice',
  'costPrice',
  'createdAt',
  'updatedAt'
];

/** Fields of a motorcycle model a product read needs to render a fitment chip. */
const MOTORCYCLE_MODEL_SELECT = 'make model yearFrom yearTo code';

// The fields PUT /api/products/:id accepts: the schema's top-level paths,
// matching `UpdateProductPayload` in frontend/src/types/product.ts. What this
// keeps out is everything else, `_id`, `__v` and the timestamps included.
// `sku` stays updatable on purpose: the pre('save') hook only mints it when it
// is absent, and the edit form exposes it.
const PRODUCT_UPDATABLE_FIELDS = [
  'sku',
  'name',
  'description',
  'category',
  'brand',
  'productModel',
  'motorcycleModels',
  'costPrice',
  'sellingPrice',
  'barcode',
  'images',
  'specifications',
  'tags',
  'isActive',
  'isDiscontinued',
];

/**
 * Verifies every id in a fitment list refers to a real motorcycle model.
 *
 * Without this a typo'd id is stored happily and simply populates to nothing,
 * so the product silently claims to fit no motorcycle while the form shows a
 * saved change.
 *
 * @param {string[]|undefined} ids
 * @returns {Promise<{ ok: true, ids: string[] } | { ok: false, message: string }>}
 */
const validateMotorcycleModels = async (ids) => {
  if (ids === undefined) return { ok: true, ids: undefined };
  if (!Array.isArray(ids)) return { ok: true, ids: undefined };
  if (ids.length === 0) return { ok: true, ids: [] };

  const unique = [...new Set(ids.map((id) => String(id)))];
  const found = await MotorcycleModel.find({ _id: { $in: unique } }).select('_id').lean();

  if (found.length !== unique.length) {
    const foundIds = new Set(found.map((doc) => String(doc._id)));
    const missing = unique.filter((id) => !foundIds.has(id));
    return {
      ok: false,
      message: `Motorcycle model not found: ${missing.join(', ')}`
    };
  }

  return { ok: true, ids: unique };
};

/**
 * Find a product already holding this barcode, if any.
 *
 * The unique partial index on Product is what actually guarantees uniqueness;
 * this lookup exists to name the offending product in the error, because
 * "Barcode already exists" leaves an admin hunting through the catalog for it.
 *
 * A blank barcode is not a conflict — barcode is optional, and blanks are
 * normalised to absent so they never collide with each other. Only active
 * products count: an archived product's barcode is free for reuse.
 *
 * @param {string|null|undefined} barcode
 * @param {string} [excludeId] Product to ignore, so an edit does not conflict with itself.
 * @returns {Promise<Object|null>}
 */
const findBarcodeConflict = async (barcode, excludeId) => {
  if (barcode === null || barcode === undefined) return null;

  const trimmed = String(barcode).trim();
  if (trimmed === '') return null;

  const query = { barcode: trimmed, isActive: true };
  if (excludeId) query._id = { $ne: excludeId };

  return Product.findOne(query).select('sku name').lean();
};

// `$in` returns documents in storage order, so put them back in ranked order.
const inRankOrder = (ids, docs) => {
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
};

const barcodeConflictMessage = (product) =>
  `Barcode already assigned to ${product.name} (${product.sku})`;

/**
 * @desc    Get all products with filters
 * @route   GET /api/products
 * @access  Private
 */
export const getProducts = asyncHandler(async (req, res) => {
  const {
    category,
    brand,
    motorcycleModel,
    active,
    discontinued,
    search,
    minPrice,
    maxPrice,
    page = 1,
    limit = 20,
    sortBy = 'relevance',
    sortOrder = 'asc'
  } = req.query;

  // Build query
  const query = {};

  if (category) {
    const categoryId = asObjectId(category);
    if (!categoryId) {
      return ApiResponse.error(res, 400, 'Invalid category ID');
    }
    query.category = categoryId;
  }

  if (brand) {
    query.brand = { $regex: escapeRegex(brand), $options: 'i' };
  }

  // Several motorcycles match ANY of them, not all: a customer with a Click
  // 125i and a PCX wants the parts fitting either bike, not only the parts
  // that happen to fit both.
  const motorcycleModelIds = parseMotorcycleModelFilter(motorcycleModel);
  if (motorcycleModelIds.length > 0) {
    query.motorcycleModels = { $in: motorcycleModelIds };
  }

  if (active !== undefined) {
    query.isActive = active === 'true';
  }
  
  if (discontinued !== undefined) {
    query.isDiscontinued = discontinued === 'true';
  }
  
  // Only a string is free text; an array or object from a crafted query string
  // is ignored rather than coerced into a pattern.
  const searchText = typeof search === 'string' ? search.trim() : '';

  if (minPrice || maxPrice) {
    query.sellingPrice = {};
    if (minPrice) query.sellingPrice.$gte = parseFloat(minPrice);
    if (maxPrice) query.sellingPrice.$lte = parseFloat(maxPrice);
  }

  // Pagination
  const pageNum = parseInt(page);
  const limitNum = Math.min(parseInt(limit), PAGINATION.MAX_LIMIT);
  const skip = (pageNum - 1) * limitNum;

  // Sort. `sortBy` lands in a property *name*, which is what CodeQL's
  // remote-property-injection query reports: the route's allow-list lives in
  // another module, so the controller was writing a key it had not checked.
  // Narrowed here, the key can only be one of the strings this file owns.
  // Sorting by cost would let a non-admin rank products by a value they may
  // not see, so for them it falls back to the default order.
  const requestedSort = asEnum(sortBy, PRODUCT_SORT_FIELDS) ?? 'relevance';
  const sortField = requestedSort === 'costPrice' && req.user?.role !== USER_ROLES.ADMIN ? 'relevance' : requestedSort;
  const ascending = sortOrder !== 'desc';

  if (searchText) {
    const { ids, total } = await rankedProductIds({
      query: searchText, filter: query, sortField, ascending, skip, limit: limitNum
    });
    const docs = await Product.find({ _id: { $in: ids } })
      .populate('category', 'name code color')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);
    return ApiResponse.paginate(res, inRankOrder(ids, docs), pageNum, limitNum, total, 'Products retrieved successfully');
  }

  const field = sortField === 'relevance' ? 'name' : sortField;
  const [products, total] = await Promise.all([
    Product.find(query)
      .populate('category', 'name code color')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT)
      // `_id` breaks ties: two products with the same name otherwise come back
      // in either order, so they swap places between refreshes and pages.
      .sort({ [field]: ascending ? 1 : -1, _id: 1 })
      .skip(skip)
      .limit(limitNum),
    Product.countDocuments(query)
  ]);

  return ApiResponse.paginate(
    res,
    products,
    pageNum,
    limitNum,
    total,
    'Products retrieved successfully'
  );
});

/**
 * @desc    Get single product
 * @route   GET /api/products/:id
 * @access  Private
 */
export const getProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // Check cache
  const cacheKey = CacheUtil.generateKey('product', id);
  const cached = await CacheUtil.get(cacheKey);
  
  if (cached) {
    return ApiResponse.success(res, 200, 'Product retrieved from cache', cached);
  }

  const product = await Product.findById(id)
    .populate('category', 'name code color')
    .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);

  if (!product) {
    return ApiResponse.error(res, 404, 'Product not found');
  }

  // Cache the result
  await CacheUtil.set(cacheKey, product, CACHE_TTL.LONG);

  return ApiResponse.success(res, 200, 'Product retrieved successfully', product);
});

/**
 * @desc    Search products (advanced)
 * @route   GET /api/products/search
 * @access  Private
 */
export const searchProducts = asyncHandler(async (req, res) => {
  const { q, motorcycleModel, limit = 10 } = req.query;

  const motorcycleModelIds = parseMotorcycleModelFilter(motorcycleModel);

  // A motorcycle filter on its own is a complete search — "show me everything
  // that fits this bike" needs no text — so the text requirement only applies
  // when no fitment was picked.
  if (!q && motorcycleModelIds.length === 0) {
    return ApiResponse.error(res, 400, 'Search query is required');
  }

  // Check cache
  const cacheKey = CacheUtil.generateKey(
    'products',
    'search',
    q ?? '',
    motorcycleModelIds.join(',') || 'any',
    limit
  );
  const cached = await CacheUtil.get(cacheKey);

  if (cached) {
    return ApiResponse.success(res, 200, 'Search results from cache', cached);
  }

  const query = { isActive: true };

  if (motorcycleModelIds.length > 0) {
    query.motorcycleModels = { $in: motorcycleModelIds };
  }

  const limitNum = parseInt(limit);
  const select = 'sku name brand productModel sellingPrice images category motorcycleModels';
  let products;

  if (typeof q === 'string' && q.trim()) {
    // Ranked before the limit is applied, so the picker's ten rows are the ten
    // best matches rather than the first ten found. Each word may hit a product
    // field or a motorcycle the product fits (mixed search).
    const { ids } = await rankedProductIds({ query: q.trim(), filter: query, limit: limitNum });
    const docs = await Product.find({ _id: { $in: ids } })
      .select(select)
      .populate('category', 'name code')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);
    products = inRankOrder(ids, docs);
  } else {
    products = await Product.find(query)
      .select(select)
      .populate('category', 'name code')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT)
      .limit(limitNum);
  }

  // Cache for short time
  await CacheUtil.set(cacheKey, products, CACHE_TTL.SHORT);

  return ApiResponse.success(res, 200, 'Search completed', products);
});

/**
 * @desc    Create new product
 * @route   POST /api/products
 * @access  Private (Admin only)
 */
export const createProduct = asyncHandler(async (req, res) => {
  const {
    sku,
    name,
    description,
    category,
    brand,
    productModel,
    motorcycleModels,
    costPrice,
    sellingPrice,
    barcode,
    images,
    specifications,
    tags,
    allowDuplicateName
  } = req.body;

  // Check if category exists
  const categoryExists = await Category.findById(asObjectId(category));
  if (!categoryExists) {
    return ApiResponse.error(res, 404, 'Category not found');
  }

  // A second product under an existing name splits one item in two: stock
  // goes to whichever one the picker shows first while staff watch the other,
  // and the photo appears on one of them only. Refuse unless the caller says
  // the twin is intended (same name, different brand, for example).
  if (allowDuplicateName !== true) {
    const twin = await findSameNamedProduct(name);
    if (twin) {
      return ApiResponse.error(res, 409, `A product named "${twin.name}" already exists (${twin.sku})`, [
        { code: 'DUPLICATE_PRODUCT_NAME', field: 'name', productId: String(twin._id), sku: twin.sku, name: twin.name }
      ]);
    }
  }

  const fitment = await validateMotorcycleModels(motorcycleModels);
  if (!fitment.ok) {
    return ApiResponse.error(res, 404, fitment.message);
  }

  const barcodeConflict = await findBarcodeConflict(barcode);
  if (barcodeConflict) {
    return ApiResponse.error(res, 400, barcodeConflictMessage(barcodeConflict));
  }

  // A hand-typed SKU may only repeat an archived product's. Checked here so the
  // message names the active holder; the partial unique index is the guarantee.
  if (sku) {
    const skuConflicts = await findActiveConflicts({ sku });
    if (skuConflicts.length) {
      return ApiResponse.error(res, 400, conflictMessage(skuConflicts, 'create this product'), skuConflicts);
    }
  }

  try {
    // Create product
    const product = await Product.create({
      sku,
      name,
      description,
      category,
      brand,
      productModel,
      motorcycleModels: fitment.ids,
      costPrice,
      sellingPrice,
      barcode,
      images,
      specifications,
      tags
    });

    const populatedProduct = await Product.findById(product._id)
      .populate('category', 'name code')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);

    // Invalidate cache
    await CacheUtil.delPattern('cache:products:*');
    await CacheUtil.delPattern('cache:category:*');
    // The singular pattern above does not match the category *list*'s key, and
    // that list caches a productCount for CACHE_TTL.LONG.
    await CacheUtil.delPattern('cache:categories:*');
    await CacheUtil.delPattern('cache:motorcycleModels:*');

    return ApiResponse.success(res, 201, 'Product created successfully', populatedProduct);
  } catch (error) {
    // Handle duplicate key error
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return ApiResponse.error(res, 400, `${field.charAt(0).toUpperCase() + field.slice(1)} already exists`);
    }
    // Re-throw other errors to be handled by error handler
    throw error;
  }
});

/**
 * @desc    Update product
 * @route   PUT /api/products/:id
 * @access  Private (Admin only)
 */
export const updateProduct = transactional(async (req, res) => {
  const { id } = req.params;

  let product = await Product.findById(id);

  if (!product) {
    return ApiResponse.error(res, 404, 'Product not found');
  }

  // If category is being updated, check if it exists
  if (req.body.category) {
    const categoryExists = await Category.findById(req.body.category);
    if (!categoryExists) {
      return ApiResponse.error(res, 404, 'Category not found');
    }
  }

  // An empty array is a legitimate update ("this part fits nothing specific"),
  // so this checks for the key's presence rather than its truthiness.
  if ('motorcycleModels' in req.body) {
    const fitment = await validateMotorcycleModels(req.body.motorcycleModels);
    if (!fitment.ok) {
      return ApiResponse.error(res, 404, fitment.message);
    }
    req.body.motorcycleModels = fitment.ids ?? [];
  }

  // Identity only has to be unique among active products, so what is checked
  // depends on the state the product ends up in.
  const willBeActive = 'isActive' in req.body ? req.body.isActive === true || req.body.isActive === 'true' : product.isActive;

  if (willBeActive && !product.isActive) {
    // Setting an archived product back to active is a restore: refuse if an
    // active product already holds its SKU, barcode or name.
    const conflicts = await findActiveConflicts(
      {
        sku: req.body.sku ?? product.sku,
        barcode: 'barcode' in req.body ? req.body.barcode : product.barcode,
        name: req.body.name ?? product.name,
      },
      id
    );
    if (conflicts.length) {
      return ApiResponse.error(res, 409, conflictMessage(conflicts, 'set this product back to active'), conflicts);
    }
  } else if (willBeActive) {
    // Excluding this product is what makes a no-op save work — re-submitting the
    // edit form without touching the barcode must not conflict with itself.
    const barcodeConflict = await findBarcodeConflict(req.body.barcode, id);
    if (barcodeConflict) {
      return ApiResponse.error(res, 400, barcodeConflictMessage(barcodeConflict));
    }
    if (req.body.sku && String(req.body.sku).trim().toUpperCase() !== product.sku) {
      const skuConflicts = await findActiveConflicts({ sku: req.body.sku }, id);
      if (skuConflicts.length) {
        return ApiResponse.error(res, 400, conflictMessage(skuConflicts, 'save this product'), skuConflicts);
      }
    }
  }

  try {
    // Update product
    product = await Product.findByIdAndUpdate(
      id,
      pickFields(req.body, PRODUCT_UPDATABLE_FIELDS),
      { new: true, runValidators: true }
    )
      .populate('category', 'name code')
      .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);
  } catch (error) {
    // The check above loses to a concurrent write; the unique index does not.
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || error.keyValue || {})[0] || 'field';
      return ApiResponse.error(
        res,
        400,
        field === 'barcode'
          ? 'Another product already uses this barcode'
          : `${field.charAt(0).toUpperCase() + field.slice(1)} already exists`
      );
    }
    throw error;
  }

  // Invalidate cache
  await CacheUtil.del(CacheUtil.generateKey('product', id));
  await CacheUtil.delPattern('cache:products:*');
  // The category list caches a productCount for CACHE_TTL.LONG, so any
  // write that changes how many products a category holds must clear it.
  // Product fitment does the same for the motorcycle-model reads.
  await CacheUtil.delPattern('cache:categories:*');
  await CacheUtil.delPattern('cache:motorcycleModels:*');

  return ApiResponse.success(res, 200, 'Product updated successfully', product);
});

/**
 * @desc    Delete product
 * @route   DELETE /api/products/:id
 * @access  Private (Admin only)
 */
export const deleteProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const product = await Product.findById(id);

  if (!product) {
    return ApiResponse.error(res, 404, 'Product not found');
  }

  // Soft delete
  product.isActive = false;
  product.isDiscontinued = true;
  await product.save();

  // Invalidate cache
  await CacheUtil.del(CacheUtil.generateKey('product', id));
  await CacheUtil.delPattern('cache:products:*');
  // The category list caches a productCount for CACHE_TTL.LONG, so any
  // write that changes how many products a category holds must clear it.
  // Product fitment does the same for the motorcycle-model reads.
  await CacheUtil.delPattern('cache:categories:*');
  await CacheUtil.delPattern('cache:motorcycleModels:*');

  return ApiResponse.success(
    res,
    200,
    'Product discontinued successfully',
    { id: product._id, name: product.name, isActive: false, isDiscontinued: true }
  );
});

/**
 * @desc    Restore an archived product
 * @route   PATCH /api/products/:id/restore
 * @access  Private (Admin only)
 *
 * Clears both flags that `deleteProduct` sets. Clearing only `isActive` would
 * leave the product invisible in the catalog's default view and still refused
 * by the stock guard, which reads either flag — a restore that does not
 * actually restore.
 *
 * Idempotent: restoring an already-active product succeeds and changes nothing.
 */
export const restoreProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const product = await Product.findById(id);

  if (!product) {
    return ApiResponse.error(res, 404, 'Product not found');
  }

  // Archived products may share a SKU, barcode or name with an active one;
  // bringing this one back may not.
  if (!product.isActive) {
    const conflicts = await findActiveConflicts(
      { sku: product.sku, barcode: product.barcode, name: product.name },
      product._id
    );
    if (conflicts.length) {
      return ApiResponse.error(res, 409, conflictMessage(conflicts, 'restore this product'), conflicts);
    }
  }

  product.isActive = true;
  product.isDiscontinued = false;
  await product.save();

  await CacheUtil.del(CacheUtil.generateKey('product', id));
  await CacheUtil.delPattern('cache:products:*');
  // The category list caches a productCount for CACHE_TTL.LONG, so any
  // write that changes how many products a category holds must clear it.
  // Product fitment does the same for the motorcycle-model reads.
  await CacheUtil.delPattern('cache:categories:*');
  await CacheUtil.delPattern('cache:motorcycleModels:*');

  const populated = await Product.findById(id)
    .populate('category', 'name code color')
    .populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);

  return ApiResponse.success(res, 200, 'Product restored successfully', populated);
});

import { deleteImageFile, getFilenameFromUrl } from '../middleware/imageUpload.js';

/** A client upload id: a UUID, or any 8-64 letters, digits and hyphens. */
const CLIENT_UPLOAD_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * @desc    Add product image (via file upload)
 * @route   POST /api/products/:id/images
 * @access  Private (Admin only)
 * @note    Accepts FormData with 'image' field and optional 'isPrimary' field
 */
export const addProductImage = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { isPrimary, clientUploadId } = req.body;

  // Check if image was processed (from uploadSingleImage + processImage middleware)
  if (!req.processedImage) {
    return ApiResponse.error(res, 400, 'Image file is required');
  }

  if (clientUploadId !== undefined && !CLIENT_UPLOAD_ID.test(String(clientUploadId))) {
    deleteImageFile(req.processedImage.filename);
    return ApiResponse.error(res, 400, 'clientUploadId must be 8-64 letters, digits or hyphens');
  }

  const product = await Product.findById(id);

  if (!product) {
    // Clean up uploaded file if product not found
    deleteImageFile(req.processedImage.filename);
    return ApiResponse.error(res, 404, 'Product not found');
  }

  // A retry of an upload that already landed: keep the first copy, drop this one.
  if (clientUploadId && product.images.some((img) => img.clientUploadId === clientUploadId)) {
    deleteImageFile(req.processedImage.filename);
    await product.populate('category', 'name code color');
    await product.populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);
    return ApiResponse.success(res, 200, 'Image already uploaded', product);
  }

  // If setting as primary, remove primary flag from others
  const shouldBePrimary = isPrimary === 'true' || isPrimary === true;
  if (shouldBePrimary) {
    product.images.forEach(img => {
      img.isPrimary = false;
    });
  }

  // Add the new image
  product.images.push({
    url: req.processedImage.url,
    isPrimary: shouldBePrimary || product.images.length === 0, // First image is primary by default
    ...(clientUploadId && { clientUploadId }),
  });

  await product.save();

  // Populate category for response
  await product.populate('category', 'name code color');
  await product.populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);

  // Invalidate cache
  await CacheUtil.del(CacheUtil.generateKey('product', id));

  return ApiResponse.success(res, 201, 'Image uploaded successfully', product);
});

/**
 * @desc    Add product image via URL (legacy support)
 * @route   POST /api/products/:id/images/url
 * @access  Private (Admin only)
 */
export const addProductImageUrl = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { url, isPrimary } = req.body;

  if (!url) {
    return ApiResponse.error(res, 400, 'Image URL is required');
  }

  const product = await Product.findById(id);

  if (!product) {
    return ApiResponse.error(res, 404, 'Product not found');
  }

  // If setting as primary, remove primary flag from others
  if (isPrimary) {
    product.images.forEach(img => {
      img.isPrimary = false;
    });
  }

  product.images.push({ url, isPrimary: isPrimary || false });
  await product.save();

  // Populate category for response
  await product.populate('category', 'name code color');
  await product.populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);

  // Invalidate cache
  await CacheUtil.del(CacheUtil.generateKey('product', id));

  return ApiResponse.success(res, 201, 'Image added successfully', product);
});

/**
 * @desc    Delete product image
 * @route   DELETE /api/products/:id/images/:imageId
 * @access  Private (Admin only)
 */
export const deleteProductImage = asyncHandler(async (req, res) => {
  const { id, imageId } = req.params;

  const product = await Product.findById(id);

  if (!product) {
    return ApiResponse.error(res, 404, 'Product not found');
  }

  const imageIndex = product.images.findIndex(
    img => img._id.toString() === imageId
  );

  if (imageIndex === -1) {
    return ApiResponse.error(res, 404, 'Image not found');
  }

  // Get the image URL before removing
  const imageUrl = product.images[imageIndex].url;

  // Remove image from array
  product.images.splice(imageIndex, 1);
  await product.save();

  // Delete the file from storage if it's a local upload
  // Handle both full URLs (http://localhost:5000/uploads/...) and relative paths (/uploads/...)
  if (imageUrl && (imageUrl.includes('/uploads/products/') || imageUrl.startsWith('/uploads/'))) {
    const filename = getFilenameFromUrl(imageUrl);
    if (filename) {
      const deleted = deleteImageFile(filename);
      if (deleted) {
        logger.info({ filename }, 'deleted image file');
      } else {
        logger.warn({ filename }, 'could not delete image file');
      }
    }
  }

  // Populate category for response
  await product.populate('category', 'name code color');
  await product.populate('motorcycleModels', MOTORCYCLE_MODEL_SELECT);

  // Invalidate cache
  await CacheUtil.del(CacheUtil.generateKey('product', id));

  return ApiResponse.success(res, 200, 'Image deleted successfully', product);
});

/**
 * @desc    Every active product in one response, with what selling needs
 * @route   GET /api/products/sellable
 * @access  Private (staff)
 *
 * For New Sale at a branch that sells without stock, which offers products it
 * has never stocked. Never carries cost.
 */
export const getSellableProducts = asyncHandler(async (req, res) => {
  const products = await Product.find({ isActive: true })
    .select('sku name brand productModel barcode sellingPrice motorcycleModels')
    .populate({ path: 'motorcycleModels', select: MOTORCYCLE_MODEL_SELECT, options: { lean: true } })
    .sort({ name: 1 })
    .lean();
  return sendCompressedList(req, res, products);
});
