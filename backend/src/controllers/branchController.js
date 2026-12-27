import Branch from '../models/Branch.js';
import User from '../models/User.js';
import asyncHandler from '../utils/asyncHandler.js';
import { transactional } from '../utils/transaction.js';
import ApiResponse from '../utils/apiResponse.js';
import CacheUtil from '../utils/cache.js';
import { escapeRegex } from '../utils/regex.js';
import { pickFields } from '../utils/pickFields.js';
import { CACHE_TTL, USER_ROLES } from '../config/constants.js';
import { allWordsFilter } from '../utils/textSearch.js';
import { asObjectId } from '../utils/narrowing.js';

/**
 * Staff identity is not customer-facing.
 *
 * `POST /auth/register-customer` is public and mints a `customer` account
 * unconditionally, and the branch reads need only `protect`. Populating the
 * manager for everyone therefore handed anyone on the internet a directory of
 * every branch with its manager's real name and work email: a ready-made
 * target list for phishing aimed at exactly the accounts holding elevated
 * roles.
 *
 * Customers keep the branch data a customer needs (name, code, address,
 * contact, hours). The route itself stays open to them, because they
 * legitimately need the branch list.
 */
const canSeeStaffIdentity = (user) => user?.role !== USER_ROLES.CUSTOMER;

// The fields PUT /api/branches/:id accepts. These are the schema's top-level
// paths and they match `UpdateBranchPayload` in frontend/src/types/branch.ts
// exactly. Deriving this from `updateBranchValidation` instead would be wrong:
// that chain declares rules for only four of them, and an allow-list built from
// it would silently stop address, contact, settings and isActive edits from
// saving. Add a field here when the client contract gains one.
const BRANCH_UPDATABLE_FIELDS = [
  'name',
  'code',
  'address',
  'contact',
  'manager',
  'settings',
  'isActive',
  'description',
];

/**
 * @desc    Get all branches
 * @route   GET /api/branches
 * @access  Private (All authenticated users)
 */
export const getBranches = asyncHandler(async (req, res) => {
  const { active, city, search, page = 1, limit = 20 } = req.query;

  // Build query
  const query = {};
  
  if (active !== undefined) {
    query.isActive = active === 'true';
  }
  
  if (city) {
    query['address.city'] = { $regex: escapeRegex(city), $options: 'i' };
  }

  if (search) {
    // Every word must appear in one of these fields (utils/textSearch.js).
    const words = allWordsFilter(search, ['name', 'code']);
    if (words) query.$and = [...(query.$and ?? []), ...words.$and];
  }

  // Whether the manager sub-document is populated depends on the caller's
  // role, so the role is part of the key. Without it the first caller's shape
  // is served to everyone for the whole TTL, in both directions: staff would
  // leak the manager to customers, and a customer request would blank the
  // manager out for staff. The route-level cacheMiddleware keys on the role for
  // the same reason.
  const showManager = canSeeStaffIdentity(req.user);

  // Check cache first
  const cacheKey = CacheUtil.generateKey(
    'branches',
    'list',
    showManager ? 'staff' : 'customer',
    JSON.stringify(query),
    page,
    limit
  );
  const cached = await CacheUtil.get(cacheKey);
  
  if (cached) {
    return ApiResponse.paginate(
      res,
      cached.branches,
      cached.page,
      cached.limit,
      cached.total,
      'Branches retrieved from cache'
    );
  }

  // Pagination
  const pageNum = parseInt(page);
  const limitNum = parseInt(limit);
  const skip = (pageNum - 1) * limitNum;

  // Execute query
  const [branches, total] = await Promise.all([
    (showManager
      ? Branch.find(query).populate('manager', 'name email')
      : Branch.find(query).select('-manager -settings'))
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 }),
    Branch.countDocuments(query)
  ]);

  // Cache the result
  await CacheUtil.set(
    cacheKey,
    { branches, page: pageNum, limit: limitNum, total },
    CACHE_TTL.LONG
  );

  return ApiResponse.paginate(
    res,
    branches,
    pageNum,
    limitNum,
    total,
    'Branches retrieved successfully'
  );
});

/**
 * @desc    Get single branch
 * @route   GET /api/branches/:id
 * @access  Private (All authenticated users)
 */
export const getBranch = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const branch = canSeeStaffIdentity(req.user)
    ? await Branch.findById(id)
        .populate('manager', 'name email role')
        .populate('staffCount')
    : await Branch.findById(id).select('-manager -settings');

  if (!branch) {
    return ApiResponse.error(res, 404, 'Branch not found');
  }

  return ApiResponse.success(res, 200, 'Branch retrieved successfully', branch);
});

/**
 * @desc    Create new branch
 * @route   POST /api/branches
 * @access  Private (Admin only)
 */
export const createBranch = asyncHandler(async (req, res) => {
  const {
    name,
    code,
    address,
    contact,
    manager,
    settings,
    description
  } = req.body;

  // Check if manager exists and has appropriate role
  if (manager) {
    const managerUser = await User.findById(asObjectId(manager));
    if (!managerUser) {
      return ApiResponse.error(res, 404, 'Manager user not found');
    }
    if (managerUser.role === USER_ROLES.CUSTOMER) {
      return ApiResponse.error(res, 400, 'Customer cannot be assigned as branch manager');
    }
  }

  // Create branch
  const branch = await Branch.create({
    name,
    code,
    address,
    contact,
    manager,
    settings,
    description
  });

  // Invalidate branches list cache
  await CacheUtil.delPattern('cache:branches:*');

  return ApiResponse.success(
    res,
    201,
    'Branch created successfully',
    branch
  );
});

/**
 * @desc    Update branch
 * @route   PUT /api/branches/:id
 * @access  Private (Admin only)
 */
export const updateBranch = asyncHandler(async (req, res) => {
  const { id } = req.params;

  let branch = await Branch.findById(id);

  if (!branch) {
    return ApiResponse.error(res, 404, 'Branch not found');
  }

  // Check if new manager exists
  if (req.body.manager) {
    const managerUser = await User.findById(asObjectId(req.body.manager));
    if (!managerUser) {
      return ApiResponse.error(res, 404, 'Manager user not found');
    }
    if (managerUser.role === USER_ROLES.CUSTOMER) {
      return ApiResponse.error(res, 400, 'Customer cannot be assigned as branch manager');
    }
  }

  // Update branch
  branch = await Branch.findByIdAndUpdate(
    id,
    pickFields(req.body, BRANCH_UPDATABLE_FIELDS),
    { new: true, runValidators: true }
  ).populate('manager', 'name email role');

  // Invalidate cache - both internal and middleware caches
  await CacheUtil.del(CacheUtil.generateKey('branch', id));
  await CacheUtil.del(CacheUtil.generateKey('branch', `/api/branches/${id}`));
  await CacheUtil.delPattern('cache:branches:*');

  return ApiResponse.success(
    res,
    200,
    'Branch updated successfully',
    branch
  );
});

/**
 * @desc    Delete branch
 * @route   DELETE /api/branches/:id
 * @access  Private (Admin only)
 */
export const deleteBranch = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const branch = await Branch.findById(id);

  if (!branch) {
    return ApiResponse.error(res, 404, 'Branch not found');
  }

  // Check if branch has associated users
  const userCount = await User.countDocuments({ branch: id });
  if (userCount > 0) {
    return ApiResponse.error(
      res,
      400,
      `Cannot delete branch. ${userCount} user(s) are assigned to this branch. Please reassign them first.`
    );
  }

  // Soft delete by setting isActive to false
  branch.isActive = false;
  await branch.save();

  // Invalidate cache - both internal and middleware caches
  await CacheUtil.del(CacheUtil.generateKey('branch', id));
  await CacheUtil.del(CacheUtil.generateKey('branch', `/api/branches/${id}`));
  await CacheUtil.delPattern('cache:branches:*');

  return ApiResponse.success(
    res,
    200,
    'Branch deactivated successfully',
    { id: branch._id, name: branch.name, isActive: false }
  );
});

/**
 * @desc    Restore an archived branch
 * @route   PATCH /api/branches/:id/restore
 * @access  Private (Admin only)
 *
 * Deleting is a soft delete, so the record survives — without this there was no
 * way back. Stock, orders and movements all keep referencing an archived
 * branch, so restoring one makes it assignable and selectable again rather than
 * repairing anything.
 *
 * Idempotent: restoring an already-active branch succeeds and changes nothing.
 */
export const restoreBranch = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const branch = await Branch.findById(id);

  if (!branch) {
    return ApiResponse.error(res, 404, 'Branch not found');
  }

  branch.isActive = true;
  await branch.save();

  // Both cache shapes, as in the delete path: branch reads are cached by
  // document id in the controller AND by request URL in the route middleware,
  // so clearing only one leaves the other serving an archived branch.
  await CacheUtil.del(CacheUtil.generateKey('branch', id));
  await CacheUtil.del(CacheUtil.generateKey('branch', `/api/branches/${id}`));
  await CacheUtil.delPattern('cache:branches:*');

  return ApiResponse.success(res, 200, 'Branch restored successfully', branch);
});

/**
 * @desc    Get branch statistics
 * @route   GET /api/branches/:id/stats
 * @access  Private (Admin, Branch Manager)
 */
export const getBranchStats = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const branch = await Branch.findById(id);

  if (!branch) {
    return ApiResponse.error(res, 404, 'Branch not found');
  }

  // Check cache
  const cacheKey = CacheUtil.generateKey('branch', id, 'stats');
  const cached = await CacheUtil.get(cacheKey);
  
  if (cached) {
    return ApiResponse.success(res, 200, 'Branch statistics retrieved from cache', cached);
  }

  // Get statistics
  const [staffCount, activeStaffCount] = await Promise.all([
    User.countDocuments({ branch: id }),
    User.countDocuments({ branch: id, isActive: true })
  ]);

  const stats = {
    branch: {
      id: branch._id,
      name: branch.name,
      code: branch.code
    },
    staff: {
      total: staffCount,
      active: activeStaffCount,
      inactive: staffCount - activeStaffCount
    },
    // Additional stats will be added in later phases (products, etc.)
    // Sales are not among them: any staff member can read this, and GET
    // /sales/stats?branch= already answers it for those who may.
    inventory: {
      totalProducts: 0, // To be implemented in Phase 4
      lowStockItems: 0   // To be implemented in Phase 4
    }
  };

  // Cache the result for 5 minutes
  await CacheUtil.set(cacheKey, stats, CACHE_TTL.SHORT);

  return ApiResponse.success(
    res,
    200,
    'Branch statistics retrieved successfully',
    stats
  );
});

/**
 * @desc    Turn selling without stock on or off for one branch
 * @route   PATCH /api/branches/:id/allow-negative-stock
 * @access  Private (Admin only)
 */
export const setAllowNegativeStock = transactional(async (req, res) => {
  const { id } = req.params;

  // $set on the one path, so the branch's other settings are left as they are.
  const branch = await Branch.findByIdAndUpdate(
    id,
    { $set: { 'settings.allowNegativeStock': req.body.enabled } },
    { new: true, runValidators: true }
  ).populate('manager', 'name email role');

  if (!branch) {
    return ApiResponse.error(res, 404, 'Branch not found');
  }

  await CacheUtil.del(CacheUtil.generateKey('branch', id));
  await CacheUtil.del(CacheUtil.generateKey('branch', `/api/branches/${id}`));
  await CacheUtil.delPattern('cache:branches:*');

  return ApiResponse.success(
    res,
    200,
    req.body.enabled ? 'Selling without stock is on for this branch' : 'Selling without stock is off for this branch',
    branch
  );
});
