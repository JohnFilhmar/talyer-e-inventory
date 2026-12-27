import MotorcycleModel from '../models/MotorcycleModel.js';
import PartKind from '../models/PartKind.js';
import PartPiece from '../models/PartPiece.js';
import Product from '../models/Product.js';
import SalesOrder from '../models/SalesOrder.js';
import Stock from '../models/Stock.js';
import { PAGINATION, USER_ROLES } from '../config/constants.js';
import { PART_SHAPES, PIECE_STATUS } from '../config/partOptions.js';
import { deleteImageFile } from '../middleware/imageUpload.js';
import ApiResponse from '../utils/apiResponse.js';
import asyncHandler from '../utils/asyncHandler.js';
import { canAccessBranch, resolveBranchScope } from '../utils/branchScope.js';
import CacheUtil from '../utils/cache.js';
import { asCount, asEnum, asObjectId, asRequestId } from '../utils/narrowing.js';
import { currentKind, likelyKinds, piecesByKind, putUpForSale, summarizeKind, writeOff } from '../utils/partPieces.js';
import { productNameKey } from '../utils/productName.js';
import { allWordsFilter } from '../utils/textSearch.js';
import { transactional } from '../utils/transaction.js';

const isAdmin = (user) => user.role === USER_ROLES.ADMIN;
const BIKE = 'make model yearFrom yearTo code';
const PEOPLE = ['sentBy', 'decidedBy', 'fits.addedBy', 'fits.confirmedBy'].map((path) => ({ path, select: 'name' }));
const PIECE_PARTS = [
  { path: 'branch', select: 'name code' },
  { path: 'kind', select: 'name isSafetyPart product', populate: { path: 'product', select: 'name sku' } },
  { path: 'staffKind', select: 'name' },
  { path: 'motorcycleModels fits.motorcycleModel', select: BIKE },
  ...PEOPLE,
];

/** Adds where a piece for sale stands, read from its stock: for sale, on an open order, or sold. */
const withAvailability = async (pieces) => {
  const ids = pieces.map(({ product }) => product).filter(Boolean);
  const rows = await Stock.find({ product: { $in: ids } }).select('product quantity reservedQuantity').lean();
  const stock = new Map(rows.map((row) => [String(row.product), row]));
  return pieces.map((piece) => {
    const row = stock.get(String(piece.product));
    const state = !row || piece.status !== 'for_sale' ? piece.status
      : row.quantity < 1 ? 'sold' : row.reservedQuantity > 0 ? 'reserved' : 'for_sale';
    return { ...piece, state };
  });
};

const presentPiece = async (id) => {
  const piece = await PartPiece.findById(id).populate(PIECE_PARTS).lean();
  return (await withAvailability([piece]))[0];
};

const own = (values, allowed) => Object.fromEntries(Object.entries(values).filter(([key, value]) => allowed.includes(key) && value !== undefined));

/** Ids that exist, so a record never points at a motorcycle that does not. */
const knownBikes = async (ids = []) =>
  MotorcycleModel.find({ _id: { $in: ids.map(asObjectId).filter(Boolean) } }).distinct('_id');

/** Loads a piece this user may open, or answers and returns null. */
const openPiece = async (req, res) => {
  const id = asObjectId(req.params.id);
  const piece = id && await PartPiece.findById(id);
  if (!piece || !canAccessBranch(req.user, piece.branch)) {
    ApiResponse.error(res, 404, 'Part not found');
    return null;
  }
  return piece;
};

/** The kind an admin settled on: one that exists, or a new one named after the piece. */
const settleKind = async (piece, { kind, newKindName }) => {
  if (kind) {
    piece.kind = (await currentKind(asObjectId(kind)))._id;
  } else if (newKindName) {
    const created = await PartKind.create({
      name: newKindName, shape: piece.shape, tags: piece.tags, motorcycleModels: piece.motorcycleModels,
      isSafetyPart: piece.safety === 'yes',
    });
    piece.kind = created._id;
  }
};

const forgetStock = () => CacheUtil.delPattern('cache:stock:*');

/**
 * @desc    Parts not in the list
 * @route   GET /api/parts/pieces
 * @access  Private (Admin, Salesperson of the branch)
 *
 * `status` also takes `sold`. For sale and sold are told apart by stock, so a
 * refund that puts one back needs no second record to say so.
 */
export const getPieces = asyncHandler(async (req, res) => {
  const scope = resolveBranchScope(req.user, isAdmin(req.user) ? req.query.branch : undefined);
  if (!scope.ok) return ApiResponse.error(res, scope.status, scope.message);
  const filters = scope.branchId ? [{ branch: scope.branchId }] : [];

  const status = asEnum(req.query.status, [...PIECE_STATUS, 'sold']);
  if (status) {
    filters.push({ status: status === 'sold' ? 'for_sale' : status });
    if (status === 'sold' || status === 'for_sale') {
      const sold = await Stock.find({ unlistedPart: true, quantity: { $lt: 1 } }).distinct('product');
      filters.push({ product: { [status === 'sold' ? '$in' : '$nin']: sold } });
    }
  }
  const search = typeof req.query.search === 'string' && allWordsFilter(req.query.search, ['number', 'description', 'tags']);
  if (search) filters.push(search);

  const query = filters.length ? { $and: filters } : {};
  const page = Math.max(1, asCount(req.query.page, 1));
  const limit = Math.min(Math.max(1, asCount(req.query.limit, PAGINATION.DEFAULT_LIMIT)), PAGINATION.MAX_LIMIT);
  // The one waiting longest is the customer waiting longest.
  const order = status === 'waiting' ? 1 : -1;
  const [pieces, total] = await Promise.all([
    PartPiece.find(query).populate(PIECE_PARTS).sort({ createdAt: order, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    PartPiece.countDocuments(query),
  ]);
  return ApiResponse.paginate(res, await withAvailability(pieces), page, limit, total, 'Parts retrieved');
});

/**
 * @desc    One part, with the orders it was on
 * @route   GET /api/parts/pieces/:id
 * @access  Private (Admin, Salesperson of the branch)
 */
export const getPiece = asyncHandler(async (req, res) => {
  const piece = await openPiece(req, res);
  if (!piece) return undefined;
  const orders = piece.product
    ? await SalesOrder.find({ 'items.product': piece.product }).select('orderNumber status createdAt').sort({ createdAt: -1 }).lean()
    : [];
  return ApiResponse.success(res, 200, 'Part retrieved', { ...(await presentPiece(piece._id)), orders });
});

const DESCRIBES = ['description', 'shape', 'condition', 'safety', 'measurements', 'tags', 'source'];

/**
 * @desc    Send a part for a price, or put it straight up for sale (admin)
 * @route   POST /api/parts/pieces
 * @access  Private (Admin, Salesperson)
 */
export const createPiece = transactional(async (req, res) => {
  const { body, user } = req;
  const scope = resolveBranchScope(user, body.branch);
  if (!scope.ok) return ApiResponse.error(res, scope.status, scope.message);
  if (!scope.branchId) return ApiResponse.error(res, 400, 'Choose a branch');
  if (!req.processedImage) return ApiResponse.error(res, 400, 'Take a photo of the part');

  const requestId = asRequestId(body.clientRequestId);
  const sent = requestId && await PartPiece.findOne({ clientRequestId: requestId, branch: scope.branchId });
  if (sent) return ApiResponse.success(res, 200, 'Already sent', await presentPiece(sent._id));

  const staffKind = body.staffKind ? (await currentKind(asObjectId(body.staffKind)))._id : undefined;
  const piece = new PartPiece({
    ...own(body, [...DESCRIBES, 'catalogueSearch', 'suggestedPrice']),
    ...(requestId && { clientRequestId: requestId }),
    branch: scope.branchId, photo: req.processedImage.url, sentBy: user._id,
    motorcycleModels: await knownBikes(body.motorcycleModels),
    shownKinds: (body.shownKinds ?? []).map(asObjectId).filter(Boolean),
    staffKind, kind: staffKind,
  });
  if (piece.safety === 'yes') piece.status = 'not_for_sale';
  await piece.validate();

  if (isAdmin(user) && body.price && piece.status === 'waiting') {
    if (!piece.kind) await settleKind(piece, { newKindName: body.newKindName || piece.description });
    await putUpForSale(piece, body, user);
    Object.assign(piece, { decidedBy: user._id, decidedAt: new Date() });
    await forgetStock();
  }
  await piece.save();
  return ApiResponse.success(res, 201, `${piece.number} saved`, await presentPiece(piece._id));
});

/**
 * @desc    Set the price, or say it is not for sale or not acceptable
 * @route   POST /api/parts/pieces/:id/decision
 * @access  Private (Admin only)
 */
export const decidePiece = transactional(async (req, res) => {
  const piece = await openPiece(req, res);
  if (!piece) return undefined;
  if (piece.status !== 'waiting') return ApiResponse.error(res, 400, `${piece.number} was already decided`);

  const { decision, note } = req.body;
  await settleKind(piece, req.body);
  if (decision === 'for_sale') {
    await putUpForSale(piece, req.body, req.user);
    await forgetStock();
  } else {
    if (!note) return ApiResponse.error(res, 400, 'Give a reason');
    piece.status = decision;
    if (req.body.safety) piece.safety = req.body.safety;
  }
  Object.assign(piece, { decisionNote: note, decidedBy: req.user._id, decidedAt: new Date() });
  await piece.save();
  return ApiResponse.success(res, 200, 'Decision saved', await presentPiece(piece._id));
});

/**
 * @desc    Correct a part's details, kind, price or cost
 * @route   PATCH /api/parts/pieces/:id
 * @access  Private (Admin only)
 */
export const updatePiece = transactional(async (req, res) => {
  const piece = await openPiece(req, res);
  if (!piece) return undefined;
  const { body } = req;
  const before = piece.safety;
  piece.set(own(body, DESCRIBES));
  if (body.motorcycleModels) piece.motorcycleModels = await knownBikes(body.motorcycleModels);
  await settleKind(piece, body);

  // A mistaken answer to the safety question can be put right. A piece already
  // approved goes back to being for sale at the price it had.
  if (piece.safety !== before) {
    if (piece.safety === 'yes' && ['waiting', 'for_sale'].includes(piece.status)) piece.status = 'not_for_sale';
    else if (piece.safety !== 'yes' && piece.status === 'not_for_sale') {
      piece.status = piece.product && piece.safety === 'no' ? 'for_sale' : 'waiting';
      if (piece.product && piece.status === 'waiting') return ApiResponse.error(res, 400, 'It already has a price, so answer Yes or No');
    }
  }

  if (piece.product && (body.price !== undefined || body.costPrice !== undefined)) {
    const stock = await Stock.findOne({ product: piece.product, branch: piece.branch });
    if (body.price !== undefined && Number(body.price) !== piece.sellingPrice) {
      if (Number(body.price) <= 0) return ApiResponse.error(res, 400, 'Set a price above ₱0');
      if (stock.quantity < 1) return ApiResponse.error(res, 400, `${piece.number} is already sold`);
      piece.sellingPrice = body.price;
      stock.sellingPrice = body.price;
      await Product.updateOne({ _id: piece.product }, { $set: { sellingPrice: body.price } });
    }
    if (body.costPrice !== undefined) {
      piece.costPrice = body.costPrice;
      stock.costPrice = body.costPrice;
      // Often learned only after it was sold, and profit is worked out from the order.
      await SalesOrder.updateMany(
        { 'items.product': piece.product, status: 'completed' },
        { $set: { 'items.$[part].unitCost': body.costPrice } },
        { arrayFilters: [{ 'part.product': piece.product }] }
      );
    }
    await stock.save();
    await forgetStock();
  }
  await piece.save();
  return ApiResponse.success(res, 200, 'Part updated', await presentPiece(piece._id));
});

/**
 * @desc    Take a part out for good
 * @route   POST /api/parts/pieces/:id/write-off
 * @access  Private (Admin only)
 */
export const writeOffPiece = transactional(async (req, res) => {
  const piece = await openPiece(req, res);
  if (!piece) return undefined;
  await writeOff(piece, req.body.reason, req.user);
  await piece.save();
  await forgetStock();
  return ApiResponse.success(res, 200, `${piece.number} written off`, await presentPiece(piece._id));
});

/**
 * @desc    Note what a part turned out to fit
 * @route   POST /api/parts/pieces/:id/fits
 * @access  Private (Admin, Salesperson of the branch)
 */
export const addFit = asyncHandler(async (req, res) => {
  const piece = await openPiece(req, res);
  if (!piece) return undefined;
  const [bike] = await knownBikes([req.body.motorcycleModel]);
  piece.fits.push({ text: req.body.text, motorcycleModel: bike, addedBy: req.user._id });
  await piece.save();
  return ApiResponse.success(res, 201, 'Saved', await presentPiece(piece._id));
});

/**
 * @desc    Confirm what a part fitted, which adds it to what is known of the kind
 * @route   POST /api/parts/pieces/:id/fits/:fitId/confirm
 * @access  Private (Admin only)
 */
export const confirmFit = transactional(async (req, res) => {
  const piece = await openPiece(req, res);
  if (!piece) return undefined;
  const fit = piece.fits.id(req.params.fitId);
  if (!fit) return ApiResponse.error(res, 404, 'Note not found');
  if (!piece.kind) return ApiResponse.error(res, 400, 'Choose what kind of part it is first');
  fit.confirmedBy = req.user._id;
  const kind = await currentKind(piece.kind);
  if (fit.motorcycleModel) kind.motorcycleModels.addToSet(fit.motorcycleModel);
  else kind.notes = [kind.notes, `Fitted: ${fit.text}`].filter(Boolean).join('\n').slice(0, 2000);
  await piece.save();
  await kind.save();
  return ApiResponse.success(res, 200, 'Confirmed', await presentPiece(piece._id));
});

/**
 * @desc    Kinds that may be the part being described, likeliest first
 * @route   POST /api/parts/matches
 * @access  Private (Admin, Salesperson)
 */
export const getMatches = asyncHandler(async (req, res) =>
  ApiResponse.success(res, 200, 'Possible matches', await likelyKinds({
    shape: asEnum(req.body.shape, PART_SHAPES),
    text: req.body.text, tags: req.body.tags, measurements: req.body.measurements,
    motorcycleModels: (req.body.motorcycleModels ?? []).map(asObjectId).filter(Boolean),
  }))
);

/** Kinds of one shape whose names share every word of the shorter one. */
const markDuplicates = (kinds) => {
  const keys = kinds.map((kind) => productNameKey(kind.name).split(' ').filter(Boolean));
  return kinds.map((kind, index) => {
    const twin = kinds.find((other, at) => {
      if (at === index || other.shape !== kind.shape) return false;
      const [short, long] = keys[index].length <= keys[at].length ? [keys[index], keys[at]] : [keys[at], keys[index]];
      return short.length > 0 && short.every((word) => long.includes(word));
    });
    return { ...kind, possibleDuplicate: twin ? { _id: twin._id, name: twin.name } : null };
  });
};

/**
 * @desc    Every kind of part on record, possible duplicates first
 * @route   GET /api/parts/kinds
 * @access  Private (Admin, Salesperson)
 */
export const getKinds = asyncHandler(async (req, res) => {
  const filters = [{ mergedInto: null }];
  const shape = asEnum(req.query.shape, PART_SHAPES);
  if (shape) filters.push({ shape });
  const search = typeof req.query.search === 'string' && allWordsFilter(req.query.search, ['name', 'aliases', 'tags', 'notes']);
  if (search) filters.push(search);
  const kinds = await PartKind.find({ $and: filters }).populate('product', 'name sku').sort({ name: 1 }).lean();
  const pieces = await piecesByKind(kinds);
  const rows = markDuplicates(kinds.map((kind) => summarizeKind(kind, pieces.get(String(kind._id)))));
  return ApiResponse.success(res, 200, 'Kinds retrieved',
    rows.sort((a, b) => Number(Boolean(b.possibleDuplicate)) - Number(Boolean(a.possibleDuplicate))));
});

/**
 * @desc    One kind and its pieces, at every branch
 * @route   GET /api/parts/kinds/:id
 * @access  Private (Admin, Salesperson)
 */
export const getKind = asyncHandler(async (req, res) => {
  const { _id } = await currentKind(asObjectId(req.params.id));
  const kind = await PartKind.findById(_id).populate('product', 'name sku').populate('motorcycleModels', BIKE).lean();
  const pieces = await PartPiece.find({ kind: _id })
    .select('number photo description condition measurements sellingPrice status product branch createdAt')
    .populate('branch', 'name code').sort({ createdAt: -1 }).lean();
  return ApiResponse.success(res, 200, 'Kind retrieved', { ...summarizeKind(kind, pieces), pieces: await withAvailability(pieces) });
});

/**
 * @desc    Correct a kind, or link it to the catalogue product it turned out to be
 * @route   PATCH /api/parts/kinds/:id
 * @access  Private (Admin only)
 */
export const updateKind = asyncHandler(async (req, res) => {
  const kind = await currentKind(asObjectId(req.params.id));
  kind.set(own(req.body, ['name', 'aliases', 'shape', 'tags', 'notes', 'isSafetyPart']));
  if (req.body.motorcycleModels) kind.motorcycleModels = await knownBikes(req.body.motorcycleModels);
  if (req.body.product === null) kind.product = undefined;
  else if (req.body.product) {
    const product = await Product.findById(asObjectId(req.body.product)).select('unlistedPart');
    if (!product || product.unlistedPart) return ApiResponse.error(res, 400, 'Choose a product from the catalogue');
    kind.product = product._id;
  }
  await kind.save();
  return ApiResponse.success(res, 200, 'Kind updated', kind);
});

/**
 * @desc    Fold a duplicate kind into another. Its pieces move; it stays on record.
 * @route   POST /api/parts/kinds/:id/merge
 * @access  Private (Admin only)
 */
export const mergeKind = transactional(async (req, res) => {
  const from = await currentKind(asObjectId(req.params.id));
  const into = await currentKind(asObjectId(req.body.into));
  if (from._id.equals(into._id)) return ApiResponse.error(res, 400, 'Choose a different kind to merge into');
  if (from.product && into.product && !from.product.equals(into.product)) {
    return ApiResponse.error(res, 400, 'These are linked to two different products. Remove one link first');
  }

  into.aliases.addToSet(from.name, ...from.aliases);
  into.tags.addToSet(...from.tags);
  into.motorcycleModels.addToSet(...from.motorcycleModels);
  into.notes = [into.notes, from.notes].filter(Boolean).join('\n').slice(0, 2000);
  into.isSafetyPart = into.isSafetyPart || from.isSafetyPart;
  into.product = into.product ?? from.product;
  from.mergedInto = into._id;
  await PartPiece.updateMany({ kind: from._id }, { $set: { kind: into._id } });
  await into.save();
  await from.save();
  return ApiResponse.success(res, 200, 'Merged', into);
});

/** Deletes the photo of a request that saved nothing: refused, or a repeat. */
export const dropUnusedPhoto = (req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode !== 201 && req.processedImage) deleteImageFile(req.processedImage.filename);
  });
  next();
};

