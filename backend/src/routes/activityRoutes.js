import express from 'express';
import { getActivity } from '../controllers/activityController.js';
import { ACTIVITY_ACTIONS } from '../models/ActivityLog.js';
import { USER_ROLES } from '../config/constants.js';
import { authorize, protect } from '../middleware/auth.js';
import handleValidationErrors from '../middleware/validationHandler.js';
import { boolRule, dateRangeRules, enumRule, idRule, paginationRules } from '../utils/queryRules.js';

const router = express.Router();

// GET /api/activity - Who did what. Read only: there is no route that writes,
// edits or deletes an entry.
router.get(
  '/',
  protect,
  authorize(USER_ROLES.ADMIN),
  [
    idRule('user'),
    idRule('branch'),
    idRule('entity_id'),
    enumRule('action', ACTIVITY_ACTIONS),
    boolRule('money'),
    ...dateRangeRules(),
    ...paginationRules(),
  ],
  handleValidationErrors,
  getActivity
);

export default router;
