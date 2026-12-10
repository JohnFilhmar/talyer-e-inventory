/**
 * Longest barcode the API accepts, mirroring BARCODE_MAX_LENGTH in
 * backend/src/routes/productRoutes.js. Room for a long Code 128 or QR value.
 */
export const BARCODE_MAX_LENGTH = 128;

/**
 * Characters a barcode may not hold: control and invisible (format) characters.
 * Everything else is allowed, since Code 128 encodes all printable ASCII and QR
 * carries any text; these alone would let two codes that look identical be
 * stored as different values. Mirrors BARCODE_FORBIDDEN on the backend.
 */
export const BARCODE_FORBIDDEN = /[\p{Cc}\p{Cf}]/u;

/**
 * Turn a decoded value into the code to save or look up: control and invisible
 * characters removed, ends trimmed. GS1-128 labels carry an invisible group
 * separator between fields; removing it here keeps such a label valid and makes
 * a scan match what was saved from an earlier scan.
 *
 * @param raw - The detector's `rawValue`.
 * @returns The cleaned code; empty when nothing printable was read.
 */
export function cleanScannedCode(raw: string): string {
  return raw.replace(new RegExp(BARCODE_FORBIDDEN.source, 'gu'), '').trim();
}
