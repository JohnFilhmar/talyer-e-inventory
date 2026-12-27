import express from 'express';
import { body, param } from 'express-validator';
import {
  PART_CONDITIONS, PART_MEASUREMENTS, PART_SAFETY, PART_SHAPES, PART_SOURCES,
} from '../config/partOptions.js';
import { USER_ROLES } from '../config/constants.js';
import * as parts from '../controllers/partController.js';
import { authorize, protect } from '../middleware/auth.js';
import { handleUploadError, processImage, uploadSingleImage } from '../middleware/imageUpload.js';
import handleValidationErrors from '../middleware/validationHandler.js';
import { hideCostFromNonAdmins } from '../middleware/hideCost.js';

const router = express.Router();
router.use(hideCostFromNonAdmins);

const staff = [protect, authorize(USER_ROLES.ADMIN, USER_ROLES.SALESPERSON)];
const admin = [protect, authorize(USER_ROLES.ADMIN)];
const id = param(['id', 'fitId']).optional().isMongoId().withMessage('Invalid id');

const text = (field, max, message) => body(field).isString().trim().isLength({ min: 1, max }).withMessage(message);
const oneOf = (field, values, message) => body(field).isString().isIn(values).withMessage(message);
const money = (field, name) => body(field).optional().isFloat({ min: 0, max: 1_000_000 }).withMessage(`${name} must be ₱0 or more`).toFloat();
const list = (field, max) => body(field).optional().isArray({ max }).withMessage(`${field} must be a list of up to ${max}`);

const details = (required) => {
  const rule = (chain) => (required ? chain : chain.optional());
  return [
    rule(text('description', 150, 'Describe the part in up to 150 letters')),
    rule(oneOf('shape', PART_SHAPES, 'Choose what it looks like')),
    rule(oneOf('condition', PART_CONDITIONS, 'Choose its condition')),
    rule(oneOf('safety', PART_SAFETY, 'Say whether it is for brakes, steering or wheels')),
    oneOf('source', PART_SOURCES, 'Choose where it came from').optional(),
    list('tags', 20), body('tags.*').isString().trim().isLength({ min: 1, max: 40 }).withMessage('A tag is up to 40 letters'),
    list('motorcycleModels', 50), body('motorcycleModels.*').isMongoId().withMessage('Invalid motorcycle'),
    body('measurements').optional().isObject().withMessage('Invalid measurements'),
    ...PART_MEASUREMENTS.map((name) =>
      body(`measurements.${name}`).optional().isFloat({ min: 0, max: 5000 }).withMessage('A measurement is 0 to 5000 mm').toFloat()),
    body('kind').optional().isMongoId().withMessage('Invalid kind'),
    text('newKindName', 150, 'Name the new kind in up to 150 letters').optional(),
    money('price', 'Price'), money('costPrice', 'Cost'),
  ];
};

/** The form arrives with its photo, so its fields come as one JSON text. */
const readForm = (req, res, next) => {
  try {
    req.body = JSON.parse(req.body?.details ?? '{}');
  } catch {
    return res.status(400).json({ success: false, message: 'The form could not be read' });
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {};
  return next();
};

router.get('/pieces', staff, parts.getPieces);
router.get('/pieces/:id', staff, id, handleValidationErrors, parts.getPiece);
router.post(
  '/pieces', staff, uploadSingleImage, handleUploadError, readForm,
  [
    ...details(true), text('catalogueSearch', 100, 'Search the catalogue first'), money('suggestedPrice', 'Suggested price'),
    body('branch').optional().isMongoId().withMessage('Invalid branch'),
    body('staffKind').optional().isMongoId().withMessage('Invalid kind'),
    list('shownKinds', 12),
  ],
  handleValidationErrors, processImage, parts.dropUnusedPhoto, parts.createPiece
);
router.patch('/pieces/:id', admin, id, details(false), handleValidationErrors, parts.updatePiece);
router.post(
  '/pieces/:id/decision', admin, id, details(false),
  [oneOf('decision', ['for_sale', 'rejected', 'not_for_sale'], 'Choose a decision'), text('note', 500, 'A note is up to 500 letters').optional()],
  handleValidationErrors, parts.decidePiece
);
router.post('/pieces/:id/write-off', admin, id, text('reason', 500, 'Give a reason'), handleValidationErrors, parts.writeOffPiece);
router.post(
  '/pieces/:id/fits', staff, id,
  [text('text', 200, 'Say what it fitted'), body('motorcycleModel').optional().isMongoId().withMessage('Invalid motorcycle')],
  handleValidationErrors, parts.addFit
);
router.post('/pieces/:id/fits/:fitId/confirm', admin, id, handleValidationErrors, parts.confirmFit);

router.post(
  '/matches', staff,
  [
    oneOf('shape', PART_SHAPES, 'Choose what it looks like'), text('text', 200, 'Text is up to 200 letters').optional(),
    list('tags', 20), body('tags.*').isString(), list('motorcycleModels', 50), body('measurements').optional().isObject(),
  ],
  handleValidationErrors, parts.getMatches
);

router.get('/kinds', staff, parts.getKinds);
router.get('/kinds/:id', staff, id, handleValidationErrors, parts.getKind);
router.patch(
  '/kinds/:id', admin, id,
  [
    text('name', 150, 'Name it in up to 150 letters').optional(), oneOf('shape', PART_SHAPES, 'Choose what it looks like').optional(),
    body('notes').optional().isString().isLength({ max: 2000 }).withMessage('Notes are up to 2000 letters'),
    list('aliases', 50), body('aliases.*').isString().trim().isLength({ min: 1, max: 150 }),
    list('tags', 50), body('tags.*').isString().trim().isLength({ min: 1, max: 40 }),
    list('motorcycleModels', 100), body('motorcycleModels.*').isMongoId(),
    body('isSafetyPart').optional().isBoolean({ strict: true }).withMessage('Invalid safety answer'),
    body('product').optional({ values: 'null' }).isMongoId().withMessage('Invalid product'),
  ],
  handleValidationErrors, parts.updateKind
);
router.post('/kinds/:id/merge', admin, id, body('into').isMongoId().withMessage('Choose a kind to merge into'), handleValidationErrors, parts.mergeKind);

export default router;
