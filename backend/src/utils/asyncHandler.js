import { withActor } from './activity.js';

// Async handler wrapper to eliminate try-catch blocks
// Wraps async route handlers and passes errors to error middleware
//
// The handler also runs as the signed-in user, so what it saves is recorded
// against them. Here rather than in `protect`: file uploads are parsed in
// between, and stream callbacks do not reliably keep the async context.
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(withActor(req, () => fn(req, res, next))).catch(next);
};

export default asyncHandler;
