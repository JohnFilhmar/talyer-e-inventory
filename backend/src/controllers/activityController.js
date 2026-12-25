import ActivityLog, { ACTIVITY_ACTIONS } from '../models/ActivityLog.js';
import asyncHandler from '../utils/asyncHandler.js';
import ApiResponse from '../utils/apiResponse.js';
import { PAGINATION } from '../config/constants.js';
import { asEnum, asObjectId } from '../utils/narrowing.js';
import { createdAtRange } from '../utils/reportingPeriod.js';

/**
 * @desc    What people did, newest first
 * @route   GET /api/activity
 * @access  Private (Admin only)
 */
export const getActivity = asyncHandler(async (req, res) => {
  const { user, branch, action, money, startDate, endDate } = req.query;

  const query = {};
  if (user) query['actor.id'] = asObjectId(user);
  if (branch) query.branch = asObjectId(branch);
  if (req.query.entity_id) query.entityId = asObjectId(req.query.entity_id);
  if (action) query.action = asEnum(action, ACTIVITY_ACTIONS);
  if (money === 'true') query.payment = { $exists: true };
  const createdAt = createdAtRange(startDate, endDate);
  if (createdAt) query.createdAt = createdAt;

  const page = parseInt(req.query.page, 10) || 1;
  const limit = Math.min(parseInt(req.query.limit, 10) || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);

  const [entries, total] = await Promise.all([
    ActivityLog.find(query)
      .populate('branch', 'name code')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ActivityLog.countDocuments(query),
  ]);

  return ApiResponse.paginate(res, entries, page, limit, total, 'Activity retrieved successfully');
});
