import User from '../models/User.js';
import asyncHandler from '../utils/asyncHandler.js';
import { generateToken, generateRefreshToken } from '../utils/jwt.js';
import ApiResponse from '../utils/apiResponse.js';
import { USER_ROLES } from '../config/constants.js';
import { isDebugEnvironment } from '../utils/environment.js';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { issueCsrfToken, clearCsrfToken } from '../middleware/csrf.js';
import { recordSession } from '../utils/activity.js';
import { asText } from '../utils/narrowing.js';

// Cookie options for refresh token
// The permissive values require an explicitly declared debug environment.
// Gating the SAFE value on `=== 'production'` was fail-open: NODE_ENV unset, or
// spelled PRODUCTION, prod or staging, sent a 30-day refresh cookie without
// Secure and with SameSite=lax. This is the same shape GAP-005 removed from the
// reset-token echo and the error handler; it was left until last because the
// naive inversion sets Secure on plain-HTTP localhost and a browser will not
// store that, which breaks local login. `npm run dev` now sets
// NODE_ENV=development explicitly, so the debug branch is reached deliberately
// rather than by the absence of a value.
const getRefreshTokenCookieOptions = () => ({
  httpOnly: true,
  secure: !isDebugEnvironment(),
  sameSite: isDebugEnvironment() ? 'lax' : 'strict',
  maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  path: '/',
});

/**
 * Set refresh token as httpOnly cookie
 */
const setRefreshTokenCookie = (res, refreshToken) => {
  res.cookie('refreshToken', refreshToken, getRefreshTokenCookieOptions());
  // Issued here rather than at each call site so the CSRF token and the cookie
  // it protects are always established together — a refresh cookie without a
  // matching CSRF cookie silently falls into the migration allowance in
  // requireCsrfToken and loses its protection.
  issueCsrfToken(res);
};

/**
 * Clear refresh token cookie
 */
const clearRefreshTokenCookie = (res) => {
  // Same attributes as the set, minus the lifetime. A clear that does not match
  // the original on secure/sameSite is not guaranteed to replace it: a browser
  // will not let a non-Secure write overwrite a Secure cookie, so a mismatched
  // clear can leave a live 30-day refresh token in place after logout. Deriving
  // both from one function is what keeps them from drifting apart.
  const { maxAge, ...clearOptions } = getRefreshTokenCookieOptions();
  res.cookie('refreshToken', '', { ...clearOptions, expires: new Date(0) });
  clearCsrfToken(res);
};

// @desc    Register new user
// @route   POST /api/auth/register
// @access  Public
const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  // Validation
  if (!name || !email || !password) {
    return ApiResponse.error(res, 400, 'Please provide name, email and password');
  }

  // Check if user exists
  const userExists = await User.findOne({ email: asText(email) });

  if (userExists) {
    return ApiResponse.error(res, 400, 'User already exists');
  }

  // Public registration always creates a customer. Privileged accounts are
  // created through the admin-only POST /api/users route.
  const user = await User.create({
    name,
    email,
    password,
    role: USER_ROLES.CUSTOMER,
  });

  if (user) {
    // Generate tokens
    const accessToken = generateToken(user);
    const refreshToken = generateRefreshToken(user._id);

    // Save refresh token to user
    user.refreshToken = refreshToken;
    await user.save();

    // Set refresh token as httpOnly cookie
    setRefreshTokenCookie(res, refreshToken);

    return ApiResponse.success(res, 201, 'User registered successfully', {
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      accessToken,
    });
  } else {
    return ApiResponse.error(res, 400, 'Invalid user data');
  }
});

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  // Validation
  if (!email || !password) {
    return ApiResponse.error(res, 400, 'Please provide email and password');
  }

  // Check for user (include password for comparison)
  const user = await User.findOne({ email: asText(email) }).select('+password');

  if (!user) {
    return ApiResponse.error(res, 401, 'Invalid credentials');
  }

  // Check if user is active
  if (!user.isActive) {
    await recordSession('login_failed', user, req, 'Account is deactivated');
    return ApiResponse.error(res, 401, 'Account is deactivated');
  }

  // Check password
  const isMatch = await user.comparePassword(password);

  if (!isMatch) {
    await recordSession('login_failed', user, req);
    return ApiResponse.error(res, 401, 'Invalid credentials');
  }

  // Generate tokens
  const accessToken = generateToken(user);
  const refreshToken = generateRefreshToken(user._id);

  // Save refresh token to user
  user.refreshToken = refreshToken;
  await user.save();

  // Set refresh token as httpOnly cookie
  setRefreshTokenCookie(res, refreshToken);

  await recordSession('login', user, req);

  return ApiResponse.success(res, 200, 'Login successful', {
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      branch: user.branch,
    },
    accessToken,
  });
});

// @desc    Refresh access token
// @route   POST /api/auth/refresh-token
// @access  Public
const refreshToken = asyncHandler(async (req, res) => {
  // Get refresh token from httpOnly cookie or request body (fallback)
  const token = req.cookies?.refreshToken || req.body?.refreshToken;

  if (!token) {
    return ApiResponse.error(res, 401, 'No refresh token provided');
  }

  try {
    // Verify refresh token
    const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);

    // Find user and check if refresh token matches
    const user = await User.findById(decoded.id).select('+refreshToken');

    if (!user || user.refreshToken !== token) {
      clearRefreshTokenCookie(res);
      return ApiResponse.error(res, 401, 'Invalid refresh token');
    }

    if (!user.isActive) {
      clearRefreshTokenCookie(res);
      return ApiResponse.error(res, 401, 'Account is deactivated');
    }

    // Generate new access token
    const newAccessToken = generateToken(user);

    // A successful refresh does not re-issue the refresh cookie, so this is the
    // only place a session established before CSRF protection shipped can pick
    // up a token. Without it those sessions would sit in requireCsrfToken's
    // migration allowance for the full 30-day refresh lifetime instead of
    // becoming protected after one refresh. Rotating it on every refresh also
    // keeps the CSRF token's lifetime tied to active use rather than to the
    // moment of login.
    issueCsrfToken(res);

    return ApiResponse.success(res, 200, 'Token refreshed successfully', {
      accessToken: newAccessToken,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        branch: user.branch,
      },
    });
  } catch (error) {
    clearRefreshTokenCookie(res);
    return ApiResponse.error(res, 401, 'Invalid or expired refresh token');
  }
});

// @desc    Logout user
// @route   POST /api/auth/logout
// @access  Private
const logout = asyncHandler(async (req, res) => {
  // Clear refresh token from database
  const user = await User.findById(req.user._id);
  
  if (user) {
    user.refreshToken = undefined;
    await user.save();
  }

  await recordSession('logout', req.user, req);

  // Clear the httpOnly cookie
  clearRefreshTokenCookie(res);

  return ApiResponse.success(res, 200, 'Logout successful');
});

// @desc    Request a password reset token
// @route   POST /api/auth/forgot-password
// @access  Public
const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return ApiResponse.error(res, 400, 'Please provide an email');
  }

  // Always answer identically so the endpoint cannot be used to discover
  // which email addresses have accounts.
  const genericMessage =
    'If an account exists for that email, a password reset token has been issued';

  const user = await User.findOne({ email: asText(email) });

  if (!user) {
    return ApiResponse.success(res, 200, genericMessage);
  }

  const resetToken = user.getResetPasswordToken();
  await user.save();

  // There is no mail transport in this project, so the token is echoed in
  // development and test to keep the flow usable locally and under test.
  //
  // The test is affirmative, not `!== 'production'`. Gating on production fails
  // open: NODE_ENV unset, or spelled `PRODUCTION`, `prod` or `staging`, took
  // the echoing branch and handed any caller a working reset token for any
  // account. Anything not explicitly a debug environment is treated as
  // production.
  if (!isDebugEnvironment()) {
    return ApiResponse.success(res, 200, genericMessage);
  }

  return ApiResponse.success(res, 200, genericMessage, { resetToken });
});

// @desc    Reset password
// @route   POST /api/auth/reset-password
// @access  Public
const resetPassword = asyncHandler(async (req, res) => {
  const { resetToken, newPassword } = req.body;

  if (!resetToken || !newPassword) {
    return ApiResponse.error(res, 400, 'Please provide reset token and new password');
  }

  if (newPassword.length < 6) {
    return ApiResponse.error(res, 400, 'Password must be at least 6 characters');
  }

  // Hash the reset token to compare with database
  const hashedToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  // Find user with valid reset token
  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpire: { $gt: Date.now() },
  }).select('+resetPasswordToken +resetPasswordExpire');

  if (!user) {
    return ApiResponse.error(res, 400, 'Invalid or expired reset token');
  }

  // Set new password
  user.password = newPassword;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpire = undefined;
  // Reset is the one flow whose whole purpose is remediating a compromise, so
  // the stored refresh token has to go with the password. Leaving it lets an
  // attacker's 30-day cookie keep minting access tokens after the victim has
  // "recovered" the account. `changeUserPassword` and `deactivateUser` already
  // clear it; this path was the only one that did not.
  user.refreshToken = undefined;
  await user.save();

  await recordSession('password_changed', user, req);

  return ApiResponse.success(res, 200, 'Password reset successful');
});

// @desc    Register new customer (public registration)
// @route   POST /api/auth/register-customer
// @access  Public
const registerCustomer = asyncHandler(async (req, res) => {
  const { name, email, password, phone } = req.body;

  // Validation
  if (!name || !email || !password) {
    return ApiResponse.error(res, 400, 'Please provide name, email and password');
  }

  // Check if user exists
  const userExists = await User.findOne({ email: asText(email) });

  if (userExists) {
    return ApiResponse.error(res, 400, 'An account with this email already exists');
  }

  // Create customer user (role is always 'customer', no branch required)
  const user = await User.create({
    name,
    email,
    password,
    phone,
    role: 'customer', // Always customer for public registration
    // No branch for customers - they can shop from any branch
  });

  if (user) {
    // Generate tokens
    const accessToken = generateToken(user);
    const refreshToken = generateRefreshToken(user._id);

    // Save refresh token to user
    user.refreshToken = refreshToken;
    await user.save();

    // Set refresh token as httpOnly cookie
    setRefreshTokenCookie(res, refreshToken);

    return ApiResponse.success(res, 201, 'Account created successfully', {
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      accessToken,
    });
  } else {
    return ApiResponse.error(res, 400, 'Invalid user data');
  }
});

// @desc    Get current user
// @route   GET /api/auth/me
// @access  Private
const getMe = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).populate('branch', 'name code');

  return ApiResponse.success(res, 200, 'User retrieved successfully', user);
});

export {
  register,
  registerCustomer,
  login,
  refreshToken,
  logout,
  forgotPassword,
  resetPassword,
  getMe,
  // Exported for tests. Asserting the attribute matrix over HTTP is not
  // practical: varying NODE_ENV re-enables authLimiter, which skips only when
  // NODE_ENV is exactly 'test', so a table-driven test spends the 10-request
  // budget and starts getting 429s.
  getRefreshTokenCookieOptions
};
