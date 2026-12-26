import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/apiResponse.js';
import { asObjectId } from '../utils/narrowing.js';
import { createdAtRange } from '../utils/reportingPeriod.js';
import { buildSalesReport } from '../utils/salesReport.js';

const LONGEST_RANGE_DAYS = 366;

/**
 * @desc    Sales, items and profit of a period, for all branches or one
 * @route   GET /api/reports/sales
 * @access  Private (Admin only)
 */
export const getSalesReport = asyncHandler(async (req, res) => {
  const startDate = String(req.query.startDate);
  const endDate = String(req.query.endDate);
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
  if (days < 1) return ApiResponse.error(res, 400, 'The start date must come before the end date');
  if (days > LONGEST_RANGE_DAYS) return ApiResponse.error(res, 400, 'Choose a period of one year or less');

  const branch = req.query.branch ? asObjectId(req.query.branch) : null;
  const report = await buildSalesReport({ branch, startDate, endDate, range: createdAtRange(startDate, endDate) });
  return ApiResponse.success(res, 200, 'Sales report retrieved successfully', report);
});
