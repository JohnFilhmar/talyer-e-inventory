import mongoose from 'mongoose';
import {
  PART_CONDITIONS, PART_MEASUREMENTS, PART_SAFETY, PART_SHAPES, PART_SOURCES, PIECE_STATUS,
} from '../config/partOptions.js';
import { recordsActivity } from '../utils/activity.js';
import { highestSuffix, nextIdentifier } from '../utils/sequence.js';
import './PartKind.js';

const ref = (model) => ({ type: mongoose.Schema.Types.ObjectId, ref: model });
const PREFIX = 'U-';

/**
 * One physical part that is not in the catalogue. Once an admin approves it,
 * `product` points at a hidden product with one unit of stock, which is what a
 * sale is made of. Whether it is reserved or sold is read from that stock row
 * and never stored here, so the two cannot disagree.
 */
const partPieceSchema = new mongoose.Schema(
  {
    // Written on tape and stuck on the part. Also the hidden product's SKU.
    number: { type: String, unique: true },
    // Set by the client per attempt: a retry after a lost reply finds this one.
    clientRequestId: { type: String },
    branch: { ...ref('Branch'), required: [true, 'Branch is required'] },
    photo: { type: String, required: [true, 'A photo is required'] },
    description: { type: String, required: [true, 'Description is required'], trim: true, maxlength: [150, 'Description cannot exceed 150 characters'] },
    shape: { type: String, enum: PART_SHAPES, required: [true, 'Shape is required'] },
    condition: { type: String, enum: PART_CONDITIONS, required: [true, 'Condition is required'] },
    safety: { type: String, enum: PART_SAFETY, required: [true, 'Say whether it is for brakes, steering or wheels'] },
    measurements: Object.fromEntries(PART_MEASUREMENTS.map((name) => [name, { type: Number, min: 0, max: 5000 }])),
    motorcycleModels: [ref('MotorcycleModel')],
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
    source: { type: String, enum: PART_SOURCES, default: 'unknown' },
    // What was typed when looking for it in the catalogue first.
    catalogueSearch: { type: String, required: [true, 'Search the catalogue first'], trim: true, maxlength: 100 },

    // The admin's final word on what it is. The three below are how staff got
    // there: what was offered, what they picked, and so whether they were right.
    kind: ref('PartKind'),
    shownKinds: [ref('PartKind')],
    staffKind: ref('PartKind'),

    suggestedPrice: { type: Number, min: 0 },
    sellingPrice: { type: Number, min: 0 },
    // Absent means unknown, which is not the same as free.
    costPrice: { type: Number, min: 0 },

    status: { type: String, enum: PIECE_STATUS, default: 'waiting' },
    sentBy: { ...ref('User'), required: true },
    decidedBy: ref('User'),
    decidedAt: Date,
    decisionNote: { type: String, trim: true, maxlength: 500 },
    product: ref('Product'),

    // What it turned out to fit, told by the customer or a mechanic.
    fits: [{
      text: { type: String, required: true, trim: true, maxlength: 200 },
      motorcycleModel: ref('MotorcycleModel'),
      addedBy: ref('User'),
      confirmedBy: ref('User'),
      createdAt: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true }
);

partPieceSchema.index({ clientRequestId: 1 }, { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } });
partPieceSchema.index({ branch: 1, status: 1, createdAt: -1 });
partPieceSchema.index({ kind: 1 });
partPieceSchema.index({ product: 1 });

partPieceSchema.pre('validate', async function () {
  if (this.number) return;
  this.number = await nextIdentifier({
    key: 'part-piece', prefix: PREFIX, width: 4,
    seed: () => highestSuffix(this.constructor, 'number', PREFIX),
  });
});

partPieceSchema.plugin(recordsActivity, { entity: 'PartPiece' });

export default mongoose.model('PartPiece', partPieceSchema, 'part_pieces');
