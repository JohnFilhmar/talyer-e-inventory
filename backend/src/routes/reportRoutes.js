import express from 'express';
import { query } from 'express-validator';
import { getSalesReport } from '../controllers/reportController.js';
import { USER_ROLES } from '../config/constants.js';
import { authorize, protect } from '../middleware/auth.js';
import handleValidationErrors from '../middleware/validationHandler.js';
import { idRule } from '../utils/queryRules.js';

const router = express.Router();

/** A calendar date that exists. Reports are by whole days, so no times. */
const dayRule = (name) =>
  query(name)
    .custom((value) => {
      const day = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value) : null;
      return Boolean(day) && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
    })
    .withMessage(`${name} must be a date like 2026-12-31`);

// GET /api/reports/sales - Holds cost and profit, so admins only
router.get(
  '/sales',
  protect,
  authorize(USER_ROLES.ADMIN),
  [dayRule('startDate'), dayRule('endDate'), idRule('branch')],
  handleValidationErrors,
  getSalesReport
);

export default router;
