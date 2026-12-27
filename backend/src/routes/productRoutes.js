import express from 'express';
const router = express.Router();
import { hideCostFromNonAdmins } from '../middleware/hideCost.js';
import { refuseUnlistedParts } from '../middleware/refuseUnlistedParts.js';

// Cost price and margin are for admins only; stripped from every response below.
router.use(hideCostFromNonAdmins);
import { body, param, query } from 'express-validator';
import {
  getProducts,
  getProduct,
  searchProducts,
  getSellableProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  restoreProduct,
  addProductImage,
  addProductImageUrl,
  deleteProductImage,
  PRODUCT_SORT_FIELDS
} from '../controllers/productController.js';
import { lookupProduct } from '../controllers/productLookupController.js';
import { protect, authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  idRule,
  enumRule,
  boolRule,
  textRule,
  numberRule,
  paginationRules,
} from '../utils/queryRules.js';
import { uploadSingleImage, processImage, handleUploadError } from '../middleware/imageUpload.js';
import { USER_ROLES, SPEC_UNITS } from '../config/constants.js';

// A barcode may hold anything a symbology can encode: Code 128 covers all of
// printable ASCII (backtick, #, spaces and the rest) and QR carries any text.
// Only control and invisible characters are refused, since they would let two
// codes that look identical be stored as different values. Long enough for a
// long Code 128 or QR value; the lookup route takes the same maximum.
//
// Enforced here as well as in the frontend schema: the client can be bypassed,
// and the model itself carries no charset rule.
const BARCODE_FORBIDDEN = /[\p{Cc}\p{Cf}]/u;
const BARCODE_MAX_LENGTH = 128;

// Specification measurements and units, shared by create and update. The model
// enforces the same enums, but a schema error reaches a client as a 400 only
// through errorHandler, so the rule that must answer 400 lives here too.
const specificationRules = [
  ...['weight', 'volume'].map((field) =>
    body(`specifications.${field}`)
      .optional({ values: 'null' })
      .isFloat({ min: 0 })
      .withMessage(`Specifications ${field} must be a number of 0 or more`)
  ),
  ...[
    ['weightUnit', SPEC_UNITS.WEIGHT],
    ['volumeUnit', SPEC_UNITS.VOLUME],
    ['dimensionsUnit', SPEC_UNITS.DIMENSIONS],
  ].map(([field, units]) =>
    body(`specifications.${field}`)
      .optional({ values: 'falsy' })
      .isIn(units)
      .withMessage(`Specifications ${field} must be one of: ${units.join(', ')}`)
  ),
  ...[['size', 50], ['viscosity', 30]].map(([field, max]) =>
    body(`specifications.${field}`)
      .optional({ values: 'falsy' })
      .isString()
      .isLength({ max })
      .withMessage(`Specifications ${field} cannot exceed ${max} characters`)
  ),
];

// Validation chains
const productIdValidation = [
  param('id')
    .isMongoId()
    .withMessage('Invalid product ID')
];

const createProductValidation = [
  body('sku')
    .optional()
    .trim()
    .matches(/^[A-Z0-9-]+$/)
    .withMessage('SKU must contain only uppercase letters, numbers, and hyphens'),
  
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Product name is required')
    .isLength({ max: 200 })
    .withMessage('Product name cannot exceed 200 characters'),
  
  body('description')
    .optional()
    .trim()
    .isLength({ max: 2000 })
    .withMessage('Description cannot exceed 2000 characters'),
  
  body('category')
    .notEmpty()
    .withMessage('Category is required')
    .isMongoId()
    .withMessage('Invalid category ID'),
  
  body('brand')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Brand cannot exceed 100 characters'),
  
  body('productModel')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Product model cannot exceed 100 characters'),
  
  body('motorcycleModels')
    .optional()
    .isArray({ max: 50 })
    .withMessage('Motorcycle models must be an array of at most 50 entries'),
  
  body('motorcycleModels.*')
    .isMongoId()
    .withMessage('Invalid motorcycle model ID'),
  
  body('costPrice')
    .notEmpty()
    .withMessage('Cost price is required')
    .isFloat({ min: 0 })
    .withMessage('Cost price must be a non-negative number'),
  
  body('sellingPrice')
    .notEmpty()
    .withMessage('Selling price is required')
    .isFloat({ min: 0 })
    .withMessage('Selling price must be a non-negative number'),
  
  body('barcode')
    // A cleared barcode arrives as '' from the edit form and means "no barcode".
    // Plain .optional() only skips undefined, so '' fell through to the length
    // check and 400'd, making a barcode impossible to remove once set. Blanks are
    // normalised to absent in the model so they never collide in the unique index.
    .optional({ values: 'falsy' })
    .trim()
    .custom((value) => !BARCODE_FORBIDDEN.test(value))
    .withMessage('Barcode cannot contain control or invisible characters')
    // No minimum: shop-printed Code 39 / Code 128 labels can be shorter than
    // the 8 digits of an EAN-8, and the form never enforced one, so a short
    // alphanumeric label passed the form and was refused here with a bare 400.
    .isLength({ max: BARCODE_MAX_LENGTH })
    .withMessage(`Barcode cannot exceed ${BARCODE_MAX_LENGTH} characters`),
  
  body('images')
    .optional()
    .isArray()
    .withMessage('Images must be an array'),
  
  body('images.*.url')
    .trim()
    .isURL()
    .withMessage('Image URL must be valid'),
  
  body('images.*.isPrimary')
    .optional()
    .isBoolean()
    .withMessage('isPrimary must be a boolean'),
  
  body('specifications')
    .optional()
    .isObject()
    .withMessage('Specifications must be an object'),
  ...specificationRules,
  
  body('tags')
    .optional()
    .isArray()
    .withMessage('Tags must be an array')
];

const updateProductValidation = [
  param('id')
    .isMongoId()
    .withMessage('Invalid product ID'),
  
  body('sku')
    .optional()
    .trim()
    .matches(/^[A-Z0-9-]+$/)
    .withMessage('SKU must contain only uppercase letters, numbers, and hyphens'),
  
  body('name')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Product name cannot be empty')
    .isLength({ max: 200 })
    .withMessage('Product name cannot exceed 200 characters'),
  
  body('description')
    .optional()
    .trim()
    .isLength({ max: 2000 })
    .withMessage('Description cannot exceed 2000 characters'),
  
  body('category')
    .optional()
    .isMongoId()
    .withMessage('Invalid category ID'),
  
  body('brand')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Brand cannot exceed 100 characters'),
  
  body('productModel')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Product model cannot exceed 100 characters'),
  
  body('motorcycleModels')
    .optional()
    .isArray({ max: 50 })
    .withMessage('Motorcycle models must be an array of at most 50 entries'),
  
  body('motorcycleModels.*')
    .isMongoId()
    .withMessage('Invalid motorcycle model ID'),
  
  body('costPrice')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Cost price must be a non-negative number'),
  
  body('sellingPrice')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Selling price must be a non-negative number'),
  
  body('barcode')
    // A cleared barcode arrives as '' from the edit form and means "no barcode".
    // Plain .optional() only skips undefined, so '' fell through to the length
    // check and 400'd, making a barcode impossible to remove once set. Blanks are
    // normalised to absent in the model so they never collide in the unique index.
    .optional({ values: 'falsy' })
    .trim()
    .custom((value) => !BARCODE_FORBIDDEN.test(value))
    .withMessage('Barcode cannot contain control or invisible characters')
    // No minimum: shop-printed Code 39 / Code 128 labels can be shorter than
    // the 8 digits of an EAN-8, and the form never enforced one, so a short
    // alphanumeric label passed the form and was refused here with a bare 400.
    .isLength({ max: BARCODE_MAX_LENGTH })
    .withMessage(`Barcode cannot exceed ${BARCODE_MAX_LENGTH} characters`),
  
  body('images')
    .optional()
    .isArray()
    .withMessage('Images must be an array'),
  
  body('specifications')
    .optional()
    .isObject()
    .withMessage('Specifications must be an object'),
  ...specificationRules,
  
  body('tags')
    .optional()
    .isArray()
    .withMessage('Tags must be an array'),
  
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean'),
  
  body('isDiscontinued')
    .optional()
    .isBoolean()
    .withMessage('isDiscontinued must be a boolean')
];

const addImageValidation = [
  param('id')
    .isMongoId()
    .withMessage('Invalid product ID'),
  
  body('url')
    .trim()
    .notEmpty()
    .withMessage('Image URL is required')
    .isURL()
    .withMessage('Image URL must be valid'),
  
  body('isPrimary')
    .optional()
    .isBoolean()
    .withMessage('isPrimary must be a boolean')
];

const deleteImageValidation = [
  param('id')
    .isMongoId()
    .withMessage('Invalid product ID'),
  
  param('imageId')
    .isMongoId()
    .withMessage('Invalid image ID')
];

// `q` is optional here rather than required, because a motorcycle-model filter
// is a complete search on its own ("everything that fits a Click 125i"). The
// controller rejects the case where neither was supplied — the rule cannot live
// in a per-field chain, since it depends on two fields at once.
const searchValidation = [
  query('q')
    // `values: 'falsy'` so a cleared search box arriving as `?q=` is treated as
    // "no text" rather than failing the length check — otherwise a
    // motorcycle-only search sent from a form with an empty text input 400s.
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ min: 1 })
    .withMessage('Search query cannot be empty'),

  query('motorcycleModel')
    .optional()
    .trim()
];


// Query validation for GET /api/products (GAP-015d): no chain existed, so
// `category`, `brand` and the price bounds reached a Mongo filter
// unconstrained. `motorcycleModel` is deliberately comma-joined rather than a
// repeated parameter, so it is text rather than an id rule; the controller
// splits and validates each id in parseMotorcycleModelFilter.
const listProductsValidation = [
  idRule('category'),
  textRule('brand'),
  textRule('motorcycleModel', 1000),
  textRule('search'),
  boolRule('active'),
  boolRule('discontinued'),
  numberRule('minPrice'),
  numberRule('maxPrice'),
  enumRule('sortBy', PRODUCT_SORT_FIELDS),
  enumRule('sortOrder', ['asc', 'desc']),
  ...paginationRules()
];

// Staff only. Customers read the catalog through /api/public, which serializes
// an allow-list; these three reads return whole documents, cost price and
// margin included.
const STAFF_ROLES = [USER_ROLES.ADMIN, USER_ROLES.SALESPERSON, USER_ROLES.MECHANIC];

// Routes
// Search route must come before /:id to avoid conflicts
// Quick-scan panel: one exact barcode or SKU match among active products, with
// cost and other branches' stock left out for everyone but admins (the
// controller builds the response per role). Declared before '/:id' so
// "lookup" is never read as a product id.
router.get(
  '/lookup',
  protect,
  authorize(...STAFF_ROLES),
  [
    query('code')
      .isString()
      .trim()
      .isLength({ min: 1, max: BARCODE_MAX_LENGTH })
      .withMessage(`Scan or type a barcode or SKU (at most ${BARCODE_MAX_LENGTH} characters)`)
  ],
  validate,
  lookupProduct
);

// Every active product at once, for New Sale. Before '/:id' like the others.
router.get('/sellable', protect, authorize(...STAFF_ROLES), getSellableProducts);

router
  .route('/search')
  .get(
    protect,
    authorize(...STAFF_ROLES),
    searchValidation,
    validate,
    searchProducts
  );

router
  .route('/')
  .get(
    protect,
    authorize(...STAFF_ROLES),
    listProductsValidation,
    validate,
    getProducts
  )
  .post(
    protect,
    authorize(USER_ROLES.ADMIN),
    createProductValidation,
    validate,
    createProduct
  );

router
  .route('/:id')
  .get(
    protect,
    authorize(...STAFF_ROLES),
    productIdValidation,
    validate,
    getProduct
  )
  .put(
    protect,
    authorize(USER_ROLES.ADMIN),
    refuseUnlistedParts,
    updateProductValidation,
    validate,
    updateProduct
  )
  .delete(
    protect,
    authorize(USER_ROLES.ADMIN),
    refuseUnlistedParts,
    productIdValidation,
    validate,
    deleteProduct
  );

// Restore is a distinct verb, not a PUT with { isActive: true }: bringing a
// record back is a one-field state change and should not have to satisfy the
// full update validator or resend every field.
router
  .route('/:id/restore')
  .patch(
    protect,
    authorize(USER_ROLES.ADMIN),
    refuseUnlistedParts,
    productIdValidation,
    validate,
    restoreProduct
  );

// Image upload route (FormData with file)
router
  .route('/:id/images')
  .post(
    protect,
    authorize(USER_ROLES.ADMIN),
    refuseUnlistedParts,
    uploadSingleImage,
    handleUploadError,
    processImage,
    addProductImage
  );

// Image URL route (legacy support for URL-based images)
router
  .route('/:id/images/url')
  .post(
    protect,
    authorize(USER_ROLES.ADMIN),
    refuseUnlistedParts,
    addImageValidation,
    validate,
    addProductImageUrl
  );

router
  .route('/:id/images/:imageId')
  .delete(
    protect,
    authorize(USER_ROLES.ADMIN),
    refuseUnlistedParts,
    deleteImageValidation,
    validate,
    deleteProductImage
  );

export default router;
