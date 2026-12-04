/**
 * Symbologies the scanner asks the detector for: retail EAN/UPC on product
 * packaging, Code 128 and Code 39 for shop-printed labels, and QR. ITF, Codabar
 * and Code 93 are left out because a detector allowed to report them turns
 * stray stripes (cardboard edges, printed text) into plausible codes.
 */
export const SCAN_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] as const;

/** Identical reads in a row a value needs before it is accepted. */
export const REQUIRED_READS = 3;

/**
 * Pick the formats to request: ours, narrowed to what this device decodes.
 *
 * @param supported - `BarcodeDetector.getSupportedFormats()`, or undefined when the
 *   browser does not expose it.
 * @returns The formats to pass to the detector, or undefined to let it use its
 *   defaults when none of ours is supported (better than a detector that finds nothing).
 */
export function chooseFormats(supported: readonly string[] | undefined): string[] | undefined {
  if (!supported) return [...SCAN_FORMATS];
  const usable = SCAN_FORMATS.filter((format) => supported.includes(format));
  return usable.length > 0 ? usable : undefined;
}

/**
 * Accepts a decoded value only after it has been read on several frames in a row.
 *
 * A single frame taken while the lens is zooming or refocusing can decode to a
 * wrong number that still passes the check digit (one misread in ten does), so
 * one read is not evidence. A real code decodes the same way frame after frame;
 * a misread does not repeat. Frames with no code in them neither count nor
 * reset, so a blurred frame between two good reads costs nothing.
 *
 * @param required - Consecutive identical reads needed, at least 1.
 * @returns `push(value)`, which answers the value once it has been read
 *   `required` times in a row (and on every further identical read) or null
 *   before that, and `reset()` to start over.
 */
export function createReadConsensus(required: number = REQUIRED_READS) {
  let candidate: string | null = null;
  let count = 0;
  return {
    push(value: string): string | null {
      if (value === candidate) {
        count += 1;
      } else {
        candidate = value;
        count = 1;
      }
      return count >= Math.max(1, required) ? value : null;
    },
    reset(): void {
      candidate = null;
      count = 0;
    },
  };
}
