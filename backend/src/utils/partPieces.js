import PartKind from '../models/PartKind.js';
import PartPiece from '../models/PartPiece.js';
import Product from '../models/Product.js';
import Stock from '../models/Stock.js';
import { PART_MEASUREMENTS } from '../config/partOptions.js';
import { roundCurrency } from './currency.js';
import { createMovementWithOldQuantity, MOVEMENT_TYPES } from './stockMovement.js';

const refusal = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** The kind an id stands for, following a merge to the record that was kept. */
export const currentKind = async (id) => {
  const kind = await PartKind.findById(id);
  if (!kind) throw refusal('That kind of part was not found', 404);
  return kind.mergedInto ? currentKind(kind.mergedInto) : kind;
};

/**
 * Put a waiting piece up for sale: gives it a hidden product and one unit of
 * stock at its branch. Call it inside a transaction with the piece's own save.
 *
 * @param {import('mongoose').Document} piece
 * @param {{ price: number, costPrice?: number, safety?: string }} terms
 * @param {{ _id: unknown }} admin
 */
export const putUpForSale = async (piece, { price, costPrice, safety }, admin) => {
  const sellingPrice = roundCurrency(Number(price) || 0);
  if (sellingPrice <= 0) throw refusal('Set a price above ₱0');
  const kind = piece.kind ? await PartKind.findById(piece.kind) : null;
  if (!kind) throw refusal('Choose what kind of part it is, or name a new kind');
  if (safety) piece.safety = safety;
  if (piece.safety !== 'no' || kind.isSafetyPart) {
    throw refusal(piece.safety === 'unsure'
      ? 'Say whether it is for brakes, steering or wheels first'
      : 'Unidentified brake, steering and wheel parts cannot be sold');
  }
  // It may have turned out to be a brake product, which nobody was asked about.
  if (kind.product && safety !== 'no') {
    throw refusal('This kind is now a catalogue product. Confirm it is not for brakes, steering or wheels');
  }

  const product = await Product.create({
    sku: piece.number, name: `${piece.number} ${piece.description}`, description: piece.description,
    sellingPrice, costPrice, images: [{ url: piece.photo, isPrimary: true }], unlistedPart: true,
  });
  const stock = await Stock.create({
    product: product._id, branch: piece.branch, quantity: 1, reorderPoint: 0, reorderQuantity: 0,
    sellingPrice, costPrice, unlistedPart: true,
  });
  await createMovementWithOldQuantity(stock, 0, {
    type: MOVEMENT_TYPES.INITIAL, notes: `${piece.number} put up for sale`, performedBy: admin._id,
  });
  Object.assign(piece, { status: 'for_sale', sellingPrice, costPrice, product: product._id });
};

/**
 * Take a piece out for good. Refused while it is on an open order or sold.
 *
 * @param {import('mongoose').Document} piece
 * @param {string} reason
 * @param {{ _id: unknown }} admin
 */
export const writeOff = async (piece, reason, admin) => {
  if (['written_off', 'rejected'].includes(piece.status)) throw refusal(`${piece.number} is already closed`);
  if (piece.product) {
    const stock = await Stock.findOne({ product: piece.product, branch: piece.branch });
    if (!stock || stock.quantity < 1) throw refusal(`${piece.number} is already sold`);
    if (stock.reservedQuantity > 0) throw refusal(`${piece.number} is on an open order`);
    stock.quantity = 0;
    await stock.save();
    await createMovementWithOldQuantity(stock, 1, {
      type: MOVEMENT_TYPES.ADJUSTMENT_REMOVE, reason: 'written off', notes: reason, performedBy: admin._id,
    });
  }
  Object.assign(piece, { status: 'written_off', decisionNote: reason, decidedBy: admin._id, decidedAt: new Date() });
};

/** Close the pieces a refund brought back but threw away. */
export const closeDiscardedPieces = async (productIds, reason, user) => {
  for (const piece of await PartPiece.find({ product: { $in: productIds } })) {
    Object.assign(piece, {
      status: 'written_off', decisionNote: reason || 'Returned and thrown away', decidedBy: user._id, decidedAt: new Date(),
    });
    await piece.save();
  }
};

/**
 * Why an order may not include these parts as asked, or null when it may.
 * Each is one physical thing at a price an admin set, so: one of each, for sale
 * at this branch, and no discount from anyone but an admin.
 *
 * @param {Array<{ product: object, stock: object, quantity: number, discount: number, value: number }>} lines
 *   every line of the order, `value` being its price less its own discount
 * @param {{ branch: string, orderDiscount: number, isAdmin: boolean }} order
 * @returns {Promise<string|null>}
 */
export const refuseParts = async (lines, { branch, orderDiscount, isAdmin }) => {
  const parts = lines.filter(({ product }) => product.unlistedPart);
  if (parts.length === 0) return null;

  const seen = new Set();
  for (const { product, stock, quantity, discount } of parts) {
    const key = String(product._id);
    if (quantity !== 1 || seen.has(key)) return `${product.sku} is a single part, so it can only be on the sale once`;
    seen.add(key);
    const piece = await PartPiece.findOne({ product: product._id }).select('status branch').lean();
    if (piece?.status !== 'for_sale' || String(piece.branch) !== String(branch)) return `${product.sku} is not for sale at this branch`;
    // Checked even at a branch that sells without stock.
    if (!stock.hasSufficientStock(1)) return `${product.sku} is already sold or on another order`;
    if (discount > 0 && !isAdmin) return `Only an admin can discount ${product.sku}`;
  }
  const others = lines.filter(({ product }) => !product.unlistedPart).reduce((sum, { value }) => sum + value, 0);
  if (!isAdmin && roundCurrency(orderDiscount) > roundCurrency(others)) {
    return 'The discount is more than the other items are worth. Only an admin can discount a part that is not in the list';
  }
  return null;
};

const wordsOf = (...texts) =>
  new Set(texts.flat().filter(Boolean).join(' ').toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
const shared = (a, b) => [...a].filter((entry) => b.has(entry)).length;

/** 3 for a measurement within 5%, 1 within 15%: rust and a tape measure are not exact. */
const closeness = (wanted, pieces) =>
  PART_MEASUREMENTS.reduce((score, name) => {
    if (!wanted?.[name]) return score;
    const gaps = pieces.filter((piece) => piece.measurements?.[name])
      .map((piece) => Math.abs(piece.measurements[name] - wanted[name]) / wanted[name]);
    const gap = Math.min(...gaps, Infinity);
    return score + (gap <= 0.05 ? 3 : gap <= 0.15 ? 1 : 0);
  }, 0);

/** Pieces of each kind, keyed by kind id, newest first. */
export const piecesByKind = async (kinds) => {
  const pieces = await PartPiece.find({ kind: { $in: kinds.map(({ _id }) => _id) } })
    .select('kind number photo description measurements tags motorcycleModels sellingPrice status')
    .sort({ createdAt: -1 }).lean();
  return Map.groupBy(pieces, ({ kind }) => String(kind));
};

/** What a kind looks like in a list: a few photos and what its pieces were priced at. */
export const summarizeKind = (kind, pieces = []) => {
  const prices = pieces.map(({ sellingPrice }) => sellingPrice).filter((price) => price > 0);
  return {
    ...kind,
    photos: pieces.slice(0, 4).map(({ photo }) => photo),
    pieceCount: pieces.length,
    priceRange: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null,
  };
};

/**
 * Kinds that may be the part in someone's hand, likeliest first. Shape decides
 * what is offered, because it is the one thing anybody can see; the rest only
 * orders the photos. A suggestion, never an answer.
 *
 * ponytail: ranks in memory. Fine for thousands of kinds; index it if it is not.
 *
 * @param {{ shape: string, text?: string, tags?: string[], motorcycleModels?: string[], measurements?: object }} part
 * @returns {Promise<object[]>} at most 12
 */
export const likelyKinds = async ({ shape, text, tags = [], motorcycleModels = [], measurements }) => {
  const kinds = await PartKind.find({ shape, mergedInto: null }).populate('product', 'name sku').lean();
  const pieces = await piecesByKind(kinds);
  const words = wordsOf(text, tags);
  const bikes = new Set(motorcycleModels.map(String));
  return kinds
    .map((kind) => {
      const own = pieces.get(String(kind._id)) ?? [];
      const known = wordsOf(kind.name, kind.aliases, kind.tags, own.map((piece) => [piece.description, ...piece.tags]).flat());
      const fits = new Set([...kind.motorcycleModels, ...own.flatMap((piece) => piece.motorcycleModels)].map(String));
      const score = 2 * shared(words, known) + 3 * shared(bikes, fits) + closeness(measurements, own);
      return { score, summary: summarizeKind(kind, own) };
    })
    .sort((a, b) => b.score - a.score || b.summary.pieceCount - a.summary.pieceCount)
    .slice(0, 12)
    .map(({ summary }) => summary);
};
