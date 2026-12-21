import express from 'express';
import { body, param, query } from 'express-validator';
import {
  getBranches,
  getBranch,
  createBranch,
  updateBranch,
  deleteBranch,
  restoreBranch,
  getBranchStats,
  setAllowNegativeStock,
} from '../controllers/branchController.js';
import { protect, authorize } from '../middleware/auth.js';
import { checkBranchAccess } from '../middleware/branchAccess.js';
import validate from '../middleware/validate.js';
import cacheMiddleware from '../middleware/cache.js';
import { USER_ROLES, CACHE_TTL } from '../config/constants.js';
import { boolRule, paginationRules } from '../utils/queryRules.js';

const router = express.Router();

// Validation chains
// `search` and `city` both reach a Mongo $regex in getBranches. They are
// escaped there, so this cap is the second half of the pair rather than the
// defence: a bounded input keeps even a legal pattern cheap to match.
// `.isString()` is deliberate, and rejects `?search=a&search=b`, which Express
// parses into an array that would otherwise reach $regex as an array.
const listBranchesValidation = [
  query('search')
    .optional()
    .isString().withMessage('Search must be a string')
    .isLength({ max: 100 }).withMessage('Search query cannot exceed 100 characters'),
  query('city')
    .optional()
    .isString().withMessage('City must be a string')
    .isLength({ max: 100 }).withMessage('City filter cannot exceed 100 characters'),
  // The remaining parameters getBranches actually reads. GAP-015a deferred
  // these to GAP-015d, but GAP-015d's twelve routes were in stock, sales,
  // service, product and category; this file was never in its scope, so the
  // deferral pointed at a gap that closed without covering them.
  boolRule('active'),
  ...paginationRules(),
  validate
];

const branchIdValidation = [
  param('id')
    .isMongoId()
    .withMessage('Invalid branch ID format'),
  validate
];

const createBranchValidation = [
  body('name')
    .trim()
    .notEmpty().withMessage('Branch name is required')
    .isLength({ max: 100 }).withMessage('Branch name cannot exceed 100 characters'),
  body('code')
    .trim()
    .notEmpty().withMessage('Branch code is required')
    .isLength({ max: 20 }).withMessage('Branch code cannot exceed 20 characters')
    .matches(/^[A-Z0-9-]+$/).withMessage('Branch code must be uppercase alphanumeric with hyphens only'),
  body('address.street')
    .trim()
    .notEmpty().withMessage('Street address is required'),
  body('address.city')
    .trim()
    .notEmpty().withMessage('City is required'),
  body('address.province')
    .trim()
    .notEmpty().withMessage('Province is required'),
  body('contact.phone')
    .trim()
    .notEmpty().withMessage('Phone number is required')
    .matches(/^[\d\s\-\+\(\)]+$/).withMessage('Invalid phone number format'),
  // Not normalised: validator.js strips Gmail dots and +subaddressing by
  // default, so a manager's contact address was silently rewritten on save.
  // Same policy as userRoutes.js, where the same call also locked staff
  // accounts out of login. The schema handles case.
  body('contact.email')
    .optional()
    .isEmail({ allow_utf8_local_part: false }).withMessage('Invalid email format'),
  body('manager')
    .optional()
    .isMongoId().withMessage('Invalid manager ID'),
  body('settings.taxRate')
    .optional()
    .isFloat({ min: 0, max: 100 }).withMessage('Tax rate must be between 0 and 100'),
  validate
];

const updateBranchValidation = [
  param('id')
    .isMongoId()
    .withMessage('Invalid branch ID format'),
  body('name')
    .optional()
    .trim()
    .isLength({ max: 100 }).withMessage('Branch name cannot exceed 100 characters'),
  body('code')
    .optional()
    .trim()
    .isLength({ max: 20 }).withMessage('Branch code cannot exceed 20 characters')
    .matches(/^[A-Z0-9-]+$/).withMessage('Branch code must be uppercase alphanumeric with hyphens only'),
  body('contact.email')
    .optional()
    .isEmail({ allow_utf8_local_part: false }).withMessage('Invalid email format'),
  body('manager')
    .optional()
    .isMongoId().withMessage('Invalid manager ID'),
  validate
];

// Public routes (require authentication only)
router.get(
  '/',
  protect,
  listBranchesValidation,
  cacheMiddleware('branches', CACHE_TTL.LONG),
  getBranches
);

router.get(
  '/:id',
  protect,
  branchIdValidation,
  cacheMiddleware('branch', CACHE_TTL.MEDIUM),
  getBranch
);

router.get(
  '/:id/stats',
  protect,
  branchIdValidation,
  checkBranchAccess,
  getBranchStats
);

// Admin-only routes
router.post(
  '/',
  protect,
  authorize(USER_ROLES.ADMIN),
  createBranchValidation,
  createBranch
);

router.put(
  '/:id',
  protect,
  authorize(USER_ROLES.ADMIN),
  updateBranchValidation,
  updateBranch
);

router.delete(
  '/:id',
  protect,
  authorize(USER_ROLES.ADMIN),
  branchIdValidation,
  deleteBranch
);

// Bring an archived branch back. A distinct verb rather than a PUT with
// { isActive: true }: this is a one-field state change and should not have to
// satisfy the full update validator or resend every field.
router.patch(
  '/:id/restore',
  protect,
  authorize(USER_ROLES.ADMIN),
  branchIdValidation,
  restoreBranch
);

// Let this branch sell products it has no stock of, taking stock below zero
// (a dry run). Its own verb for the same reason as restore: one setting, and a
// PUT of `settings` would replace the branch's other settings with defaults.
router.patch(
  '/:id/allow-negative-stock',
  protect,
  authorize(USER_ROLES.ADMIN),
  param('id').isMongoId().withMessage('Invalid branch ID format'),
  body('enabled').isBoolean({ strict: true }).withMessage('enabled must be true or false').toBoolean(),
  validate,
  setAllowNegativeStock
);

export default router;
