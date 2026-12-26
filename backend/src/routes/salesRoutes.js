import express from 'express';
import { body, param } from 'express-validator';
import {
  getSalesOrders,
  getSalesOrder,
  getSalesOrdersByBranch,
  createSalesOrder,
  updateSalesOrderStatus,
  updateSalesOrderPayment,
  deleteSalesOrder,
  getSalesOrderInvoice,
  getSalesStatistics,
  createSalesOrderRefund,
  reviewSalesOrderRefund,
  createSalesOrderVoid
} from '../controllers/salesController.js';
import { protect, authorize } from '../middleware/auth.js';
import { checkBranchAccess } from '../middleware/branchAccess.js';
import validate from '../middleware/validate.js';
import { USER_ROLES, ORDER_STATUS, PAYMENT_STATUS } from '../config/constants.js';
import {
  idRule,
  enumRule,
  textRule,
  paginationRules,
  dateRangeRules,
} from '../utils/queryRules.js';
import { SALES_SORT_FIELDS } from '../controllers/salesController.js';

const router = express.Router();

// Validation rules
const createOrderValidation = [
  // Optional idempotency key from an offline device replaying a queued order.
  // Opaque to the server — it only ever compares it for equality.
  body('clientRequestId').optional().isString().isLength({ min: 8, max: 100 })
    .withMessage('clientRequestId must be an opaque string of 8-100 characters'),
  body('branch').notEmpty().isMongoId().withMessage('Valid branch ID is required'),
  body('customer.name').trim().notEmpty().withMessage('Customer name is required')
    .isLength({ max: 100 }).withMessage('Customer name cannot exceed 100 characters'),
  body('customer.phone').optional().trim().isLength({ max: 20 }).withMessage('Phone cannot exceed 20 characters'),
  body('customer.email').optional().trim().isEmail({ allow_utf8_local_part: false }).withMessage('Invalid email format'),
  body('items').isArray({ min: 1 }).withMessage('At least one item is required'),
  body('items.*.product').isMongoId().withMessage('Invalid product ID'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Quantity must be at least 1'),
  body('items.*.discount').optional().isFloat({ min: 0 }).withMessage('Discount cannot be negative'),
  body('taxRate').optional().isFloat({ min: 0, max: 100 }).withMessage('Tax rate must be between 0 and 100'),
  body('discount').optional().isFloat({ min: 0 }).withMessage('Discount cannot be negative'),
  body('paymentMethod')
    .isIn(['cash', 'card', 'gcash', 'paymaya', 'bank-transfer'])
    .withMessage('Invalid payment method'),
  body('amountPaid').optional().isFloat({ min: 0 }).withMessage('Amount paid cannot be negative'),
  body('notes').optional().isLength({ max: 1000 }).withMessage('Notes cannot exceed 1000 characters'),
  validate
];

const updateStatusValidation = [
  param('id').isMongoId().withMessage('Valid order ID is required'),
  body('status')
    .isIn(['processing', 'completed', 'cancelled'])
    .withMessage('Status must be processing, completed, or cancelled'),
  validate
];

const updatePaymentValidation = [
  param('id').isMongoId().withMessage('Valid order ID is required'),
  body('amountPaid').optional().isFloat({ min: 0 }).withMessage('Amount paid cannot be negative'),
  body('paymentMethod')
    .optional()
    .isIn(['cash', 'card', 'gcash', 'paymaya', 'bank-transfer'])
    .withMessage('Invalid payment method'),
  validate
];

const voidValidation = [
  param('id').isMongoId().withMessage('Valid order ID is required'),
  // Absent means the whole order.
  body('items').optional().isArray({ min: 1 }).withMessage('At least one item must be voided'),
  body('items.*.itemId').isMongoId().withMessage('Each item needs a valid item ID'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Void quantity must be at least 1').toInt(),
  body('reason')
    .isString()
    .trim()
    .isLength({ min: 3, max: 300 })
    .withMessage('Give a reason of 3 to 300 characters'),
  validate
];

const refundValidation = [
  param('id').isMongoId().withMessage('Valid order ID is required'),
  body('items').isArray({ min: 1 }).withMessage('At least one item must be refunded'),
  body('items.*.itemId').isMongoId().withMessage('Each item needs a valid item ID'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Refund quantity must be at least 1'),
  body('items.*.disposition')
    .isIn(['sellable', 'discarded'])
    .withMessage('Disposition must be sellable or discarded'),
  body('reason').optional().isString().isLength({ max: 500 }).withMessage('Reason cannot exceed 500 characters'),
  validate
];

const reviewRefundValidation = [
  param('id').isMongoId().withMessage('Valid order ID is required'),
  param('requestId').isMongoId().withMessage('Valid request ID is required'),
  body('decision').isIn(['approved', 'rejected']).withMessage('Decision must be approved or rejected'),
  body('note').optional().isString().trim().isLength({ max: 500 }).withMessage('Note cannot exceed 500 characters'),
  validate
];

const mongoIdValidation = [
  param('id').isMongoId().withMessage('Valid order ID is required'),
  validate
];

// Query validation for the read routes (GAP-015d). These had no chain at all.
// `listOrdersByBranchValidation` absorbed the old standalone `branchIdValidation`,
// which validated the path parameter and nothing else.
const listOrdersValidation = [
  idRule('branch'),
  enumRule('status', Object.values(ORDER_STATUS)),
  enumRule('paymentStatus', Object.values(PAYMENT_STATUS)),
  enumRule('refundRequest', ['pending']),
  textRule('search'),
  enumRule('sortBy', SALES_SORT_FIELDS),
  enumRule('sortOrder', ['asc', 'desc']),
  ...dateRangeRules(),
  ...paginationRules(),
  validate
];

const listOrdersByBranchValidation = [
  param('branchId').isMongoId().withMessage('Valid branch ID is required'),
  enumRule('status', Object.values(ORDER_STATUS)),
  ...dateRangeRules(),
  ...paginationRules(),
  validate
];

const statsValidation = [
  idRule('branch'),
  ...dateRangeRules(),
  validate
];

// Routes

// GET /api/sales/stats - Get sales statistics
router.get(
  '/stats',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  statsValidation,
  getSalesStatistics
);

// GET /api/sales - Get all sales orders
router.get(
  '/',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  listOrdersValidation,
  getSalesOrders
);

// GET /api/sales/branch/:branchId - Get sales orders by branch
router.get(
  '/branch/:branchId',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  listOrdersByBranchValidation,
  checkBranchAccess,
  getSalesOrdersByBranch
);

// GET /api/sales/:id - Get single sales order
router.get(
  '/:id',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  mongoIdValidation,
  getSalesOrder
);

// GET /api/sales/:id/invoice - Get sales order invoice
router.get(
  '/:id/invoice',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  mongoIdValidation,
  getSalesOrderInvoice
);

// POST /api/sales - Create new sales order
router.post(
  '/',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  createOrderValidation,
  createSalesOrder
);

// PUT /api/sales/:id/status - Update sales order status
router.put(
  '/:id/status',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  updateStatusValidation,
  updateSalesOrderStatus
);

// PUT /api/sales/:id/payment - Update sales order payment
router.put(
  '/:id/payment',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  updatePaymentValidation,
  updateSalesOrderPayment
);

// POST /api/sales/:id/voids - Void units or the whole order before it is completed and paid
router.post(
  '/:id/voids',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  voidValidation,
  createSalesOrderVoid
);

// POST /api/sales/:id/refund-requests/:requestId/review - Approve or reject a requested refund
router.post(
  '/:id/refund-requests/:requestId/review',
  protect,
  authorize(USER_ROLES.ADMIN),
  reviewRefundValidation,
  reviewSalesOrderRefund
);

// POST /api/sales/:id/refunds - Refund some or all of a paid order (GAP-050).
// A salesperson's becomes a request for an admin to review.
router.post(
  '/:id/refunds',
  protect,
  authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON),
  refundValidation,
  createSalesOrderRefund
);

// DELETE /api/sales/:id - Cancel sales order
router.delete(
  '/:id',
  protect,
  authorize(USER_ROLES.ADMIN),
  mongoIdValidation,
  deleteSalesOrder
);

export default router;
