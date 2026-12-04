export const USER_ROLES = {
  ADMIN: 'admin',
  SALESPERSON: 'salesperson',
  MECHANIC: 'mechanic',
  CUSTOMER: 'customer'
};

export const ORDER_STATUS = {
  PENDING: 'pending',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled'
};

export const SERVICE_STATUS = {
  PENDING: 'pending',
  SCHEDULED: 'scheduled',
  IN_PROGRESS: 'in-progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled'
};

export const PAYMENT_METHODS = {
  CASH: 'cash',
  CARD: 'card',
  GCASH: 'gcash',
  PAYMAYA: 'paymaya',
  BANK_TRANSFER: 'bank-transfer'
};

export const PAYMENT_STATUS = {
  PENDING: 'pending',
  PARTIAL: 'partial',
  PAID: 'paid',
  REFUNDED: 'refunded'
};

export const STOCK_TRANSFER_STATUS = {
  PENDING: 'pending',
  IN_TRANSIT: 'in-transit',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled'
};

export const SERVICE_PRIORITY = {
  LOW: 'low',
  NORMAL: 'normal',
  HIGH: 'high',
  URGENT: 'urgent'
};

/**
 * Units a product's specification measurements may be recorded in. Mirrored by
 * `SPEC_UNITS` in frontend/src/utils/validators/product.ts. A measurement with no
 * unit stored reads as the first-listed default the UI always showed: kg for
 * weight and cm for dimensions.
 */
export const SPEC_UNITS = {
  VOLUME: ['ml', 'L', 'fl oz', 'qt', 'gal'],
  WEIGHT: ['kg', 'g'],
  DIMENSIONS: ['cm', 'mm', 'in'],
};

export const CACHE_TTL = {
  SHORT: 300,        // 5 minutes
  MEDIUM: 1800,      // 30 minutes
  LONG: 3600,        // 1 hour
  VERY_LONG: 86400   // 24 hours
};

export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100
};

// The single source for upload policy. middleware/imageUpload.js declared its
// own copy and the two had already diverged: this list was missing image/webp,
// which the middleware accepted. Someone tightening the accepted types here,
// the obvious place given every other cross-cutting value lives in this file,
// would have changed nothing and believed the restriction shipped.
export const UPLOAD = {
  MAX_FILE_SIZE: 5 * 1024 * 1024, // 5MB
  ALLOWED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/jpg', 'image/webp'],
  ALLOWED_DOCUMENT_TYPES: ['application/pdf', 'image/jpeg', 'image/png']
};

export const CORS = {
  // Trimmed and filtered, because server.js matches with an exact
  // Array.includes(origin). A list written the way people write lists,
  // `a.com, b.com`, produced an entry with a leading space that could never
  // match, and the failure is silent: the allow-origin header is simply
  // omitted, the browser blocks the response including cookie-based refresh,
  // and nothing is logged server-side.
  ALLOWED_ORIGINS: (process.env.CORS_ALLOWED_ORIGINS
    ? process.env.CORS_ALLOWED_ORIGINS.split(',')
    : [process.env.CLIENT_URL || 'http://localhost:3000'])
    .map((origin) => origin.trim())
    .filter(Boolean),
  ALLOWED_METHODS: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  ALLOWED_HEADERS: [
    'Origin',
    'X-Requested-With',
    'Content-Type',
    'Accept',
    'Authorization',
    // X-Refresh-Token was listed and never sent or read by anything: the
    // refresh token travels in an httpOnly cookie. Allowing it only widened
    // the preflight surface.
    //
    // Without this the preflight for the refresh call fails and the SPA can
    // never renew a token — the header is rejected before the route is reached.
    'X-XSRF-TOKEN'
  ],
  CREDENTIALS: true,
  MAX_AGE: 86400 // 24 hours
};
