// What people choose from when they describe a part that is not in the
// catalogue. Mirrored in frontend/src/types/part.ts.
export const PART_SHAPES = ['round', 'ring', 'gear', 'lever', 'spring', 'plate', 'bolt', 'cable', 'cover', 'electrical', 'other'];
export const PART_CONDITIONS = ['good', 'worn', 'rusty', 'damaged'];
export const PART_SOURCES = ['old_stock', 'trade_in', 'customer_left', 'bought_used', 'unknown'];
/** Is it for brakes, steering or wheels? */
export const PART_SAFETY = ['no', 'yes', 'unsure'];
export const PIECE_STATUS = ['waiting', 'for_sale', 'rejected', 'not_for_sale', 'written_off'];
/** In millimetres. */
export const PART_MEASUREMENTS = ['length', 'width', 'thickness', 'outerDiameter', 'innerDiameter'];
