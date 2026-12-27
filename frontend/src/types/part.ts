import type { ProductMotorcycleModel } from './motorcycleModel';

// The choices below mirror backend/src/config/partOptions.js.
export const PART_SHAPE_LABELS = {
  round: 'Round or tube', ring: 'Ring or seal', gear: 'Gear or sprocket', lever: 'Lever or arm', spring: 'Spring',
  plate: 'Plate or bracket', bolt: 'Bolt or nut', cable: 'Cable or hose', cover: 'Cover or plastic', electrical: 'Electrical',
  other: 'Something else',
} as const;
export const PART_CONDITION_LABELS = { good: 'Good', worn: 'Worn', rusty: 'Rusty, works', damaged: 'Damaged, usable' } as const;
export const PART_SOURCE_LABELS = {
  unknown: "Don't know", old_stock: 'Old stock', trade_in: 'Trade-in', customer_left: 'Left by a customer', bought_used: 'Bought used',
} as const;
export const PART_SAFETY_LABELS = { no: 'No', yes: 'Yes', unsure: 'Not sure' } as const;
/** In millimetres. */
export const PART_MEASUREMENT_LABELS = {
  length: 'Length', width: 'Width', thickness: 'Thickness', outerDiameter: 'Outer diameter', innerDiameter: 'Inner diameter',
} as const;
/** Where a part stands. Sold and reserved are worked out from its stock. */
export const PART_STATE_LABELS = {
  waiting: 'Waiting for a price', for_sale: 'For sale', reserved: 'On an open order', sold: 'Sold',
  not_for_sale: 'Not for sale', rejected: 'Rejected', written_off: 'Written off',
} as const;

export type PartShape = keyof typeof PART_SHAPE_LABELS;
export type PartCondition = keyof typeof PART_CONDITION_LABELS;
export type PartSource = keyof typeof PART_SOURCE_LABELS;
export type PartSafety = keyof typeof PART_SAFETY_LABELS;
export type PartMeasurements = Partial<Record<keyof typeof PART_MEASUREMENT_LABELS, number>>;
export type PartState = keyof typeof PART_STATE_LABELS;

interface Named { _id: string; name: string }
interface LinkedProduct extends Named { sku: string }

/** One physical part that is not in the catalogue. */
export interface PartPiece {
  _id: string;
  /** Written on tape and stuck on the part, e.g. U-0042. */
  number: string;
  branch: Named & { code: string };
  photo: string;
  description: string;
  shape: PartShape;
  condition: PartCondition;
  safety: PartSafety;
  measurements?: PartMeasurements;
  motorcycleModels: ProductMotorcycleModel[];
  tags: string[];
  source: PartSource;
  catalogueSearch: string;
  kind?: Named & { isSafetyPart: boolean; product?: LinkedProduct };
  /** What staff picked, which an admin may have corrected. */
  staffKind?: Named;
  suggestedPrice?: number;
  sellingPrice?: number;
  /** Admins only. Absent means unknown. */
  costPrice?: number;
  state: PartState;
  sentBy?: { name: string };
  decidedBy?: { name: string };
  decidedAt?: string;
  decisionNote?: string;
  /** The hidden product a sale is made of, once approved. */
  product?: string;
  fits: { _id: string; text: string; motorcycleModel?: ProductMotorcycleModel; addedBy?: { name: string }; confirmedBy?: { name: string } }[];
  createdAt: string;
  updatedAt: string;
  /** Only when one part is opened. */
  orders?: { _id: string; orderNumber: string; status: string; createdAt: string }[];
}

/** A kind of part, as shown in a list. */
export interface PartKind extends Named {
  aliases: string[];
  shape: PartShape;
  tags: string[];
  notes?: string;
  isSafetyPart: boolean;
  product?: LinkedProduct;
  photos: string[];
  pieceCount: number;
  priceRange: { min: number; max: number } | null;
  possibleDuplicate?: Named | null;
}

export interface PartKindDetail extends PartKind {
  motorcycleModels: ProductMotorcycleModel[];
  pieces: Pick<PartPiece, '_id' | 'number' | 'photo' | 'description' | 'condition' | 'sellingPrice' | 'state' | 'branch' | 'createdAt'>[];
}

/** What is known of a part so far, for finding ones like it. */
export interface PartClues {
  shape: PartShape;
  text?: string;
  tags?: string[];
  motorcycleModels?: string[];
  measurements?: PartMeasurements;
}

export interface CreatePartPayload extends Omit<PartClues, 'text'> {
  clientRequestId: string;
  branch?: string;
  description: string;
  condition: PartCondition;
  safety: PartSafety;
  source?: PartSource;
  catalogueSearch: string;
  staffKind?: string;
  shownKinds?: string[];
  suggestedPrice?: number;
  /** Admins only: puts it up for sale at once. */
  price?: number;
  costPrice?: number;
}

export interface PartDecisionPayload {
  decision: 'for_sale' | 'rejected' | 'not_for_sale';
  price?: number;
  costPrice?: number;
  kind?: string;
  newKindName?: string;
  safety?: PartSafety;
  note?: string;
}

export type UpdatePartPayload = Partial<Pick<PartPiece, 'description' | 'condition' | 'safety' | 'costPrice'>> & {
  price?: number; kind?: string; newKindName?: string;
};
export type UpdatePartKindPayload = Partial<Pick<PartKind, 'name' | 'aliases' | 'tags' | 'notes' | 'isSafetyPart'>> & { product?: string | null };

export interface PartListParams { status?: string; branch?: string; search?: string; page?: number; limit?: number }

/** "₱60" or "₱60 to ₱120", or null when no piece had a price. */
export const priceRangeText = (range: PartKind['priceRange'], format: (amount: number) => string): string | null => {
  if (!range) return null;
  return range.min === range.max ? format(range.min) : `${format(range.min)} to ${format(range.max)}`;
};
