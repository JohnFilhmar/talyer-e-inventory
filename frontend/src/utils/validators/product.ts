import { z } from 'zod';
import { BARCODE_FORBIDDEN, BARCODE_MAX_LENGTH } from '@/lib/scanner/barcodeRules';

/**
 * SKU validation regex
 * Uppercase alphanumeric with hyphens allowed
 * Example: PROD-000001, SKU-ELEC-001
 */
const skuRegex = /^[A-Z0-9-]+$/;

/**
 * Barcode field, shared by create and update. Any printable text up to
 * BARCODE_MAX_LENGTH: Code 128 encodes every printable ASCII character and QR
 * carries any text. Only control and invisible characters are refused; see
 * lib/scanner/barcodeRules.ts, which mirrors the API's rule.
 */
const barcodeField = z
  .string()
  .max(BARCODE_MAX_LENGTH, `Barcode must not exceed ${BARCODE_MAX_LENGTH} characters`)
  .refine((value) => !BARCODE_FORBIDDEN.test(value), 'Barcode cannot contain control or invisible characters')
  .optional()
  .or(z.literal(''));

/**
 * Units a specification measurement may use, mirroring `SPEC_UNITS` in
 * backend/src/config/constants.js. The first entry is what an unset unit means.
 */
export const SPEC_UNITS = {
  volume: ['ml', 'L', 'fl oz', 'qt', 'gal'],
  weight: ['kg', 'g'],
  dimensions: ['cm', 'mm', 'in'],
} as const;

// '' is the form's "not chosen"; the submit handler drops it before sending.
const unitField = <T extends readonly [string, ...string[]]>(units: T) =>
  z.enum(units).optional().or(z.literal(''));

/**
 * Product specifications schema
 */
export const productSpecificationsSchema = z.object({
  weight: z
    .number()
    .positive('Weight must be positive')
    .optional(),
  weightUnit: unitField(SPEC_UNITS.weight),
  volume: z
    .number()
    .positive('Volume must be positive')
    .optional(),
  volumeUnit: unitField(SPEC_UNITS.volume),
  dimensions: z.object({
    length: z.number().positive('Length must be positive').optional(),
    width: z.number().positive('Width must be positive').optional(),
    height: z.number().positive('Height must be positive').optional(),
  }).optional(),
  dimensionsUnit: unitField(SPEC_UNITS.dimensions),
  size: z
    .string()
    .max(50, 'Size must not exceed 50 characters')
    .optional()
    .or(z.literal('')),
  viscosity: z
    .string()
    .max(30, 'Viscosity must not exceed 30 characters')
    .optional()
    .or(z.literal('')),
  color: z
    .string()
    .max(50, 'Color must not exceed 50 characters')
    .optional()
    .or(z.literal('')),
  material: z
    .string()
    .max(100, 'Material must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
  warranty: z
    .string()
    .max(100, 'Warranty must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
  origin: z
    .string()
    .max(100, 'Origin must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
}).refine(
  // Weight and dimensions have a unit an unset value has always meant; volume
  // has none, and "1" on its own could be a litre or a millilitre.
  (specs) => specs.volume === undefined || !!specs.volumeUnit,
  { message: 'Choose a unit for the volume', path: ['volumeUnit'] }
);

/**
 * Base product fields shared between create and update
 */
const baseProductFields = {
  name: z
    .string()
    .min(1, 'Product name is required')
    .min(2, 'Product name must be at least 2 characters')
    .max(200, 'Product name must not exceed 200 characters'),
  sku: z
    .string()
    .max(50, 'SKU must not exceed 50 characters')
    .regex(skuRegex, 'SKU must be uppercase alphanumeric (hyphens allowed)')
    .transform((val) => val.toUpperCase())
    .optional()
    .or(z.literal('')),
  description: z
    .string()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .or(z.literal('')),
  category: z
    .string()
    .min(1, 'Category is required'),
  brand: z
    .string()
    .max(100, 'Brand must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
  productModel: z
    .string()
    .max(100, 'Product model must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
  motorcycleModels: z
    .array(z.string())
    .max(50, 'Cannot list more than 50 motorcycle models')
    .optional(),
  costPrice: z
    .number()
    .min(0, 'Cost price cannot be negative'),
  sellingPrice: z
    .number()
    .min(0, 'Selling price cannot be negative'),
  barcode: barcodeField,
  specifications: productSpecificationsSchema.optional(),
  tags: z
    .array(z.string().max(50, 'Tag must not exceed 50 characters'))
    .max(20, 'Cannot have more than 20 tags')
    .optional(),
};

/**
 * Create product form schema
 * Includes refinement for sellingPrice >= costPrice
 */
export const createProductSchema = z.object(baseProductFields).refine(
  (data) => data.sellingPrice >= data.costPrice,
  {
    message: 'Selling price must be greater than or equal to cost price',
    path: ['sellingPrice'],
  }
);

/**
 * Update product form schema (all fields optional except the refinement)
 */
export const updateProductSchema = z.object({
  name: z
    .string()
    .min(2, 'Product name must be at least 2 characters')
    .max(200, 'Product name must not exceed 200 characters')
    .optional(),
  sku: z
    .string()
    .max(50, 'SKU must not exceed 50 characters')
    .regex(skuRegex, 'SKU must be uppercase alphanumeric (hyphens allowed)')
    .transform((val) => val.toUpperCase())
    .optional()
    .or(z.literal('')),
  description: z
    .string()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .or(z.literal('')),
  category: z
    .string()
    .min(1, 'Category is required')
    .optional(),
  brand: z
    .string()
    .max(100, 'Brand must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
  productModel: z
    .string()
    .max(100, 'Product model must not exceed 100 characters')
    .optional()
    .or(z.literal('')),
  motorcycleModels: z
    .array(z.string())
    .max(50, 'Cannot list more than 50 motorcycle models')
    .optional(),
  costPrice: z
    .number()
    .min(0, 'Cost price cannot be negative')
    .optional(),
  sellingPrice: z
    .number()
    .min(0, 'Selling price cannot be negative')
    .optional(),
  barcode: barcodeField,
  specifications: productSpecificationsSchema.optional(),
  tags: z
    .array(z.string().max(50, 'Tag must not exceed 50 characters'))
    .max(20, 'Cannot have more than 20 tags')
    .optional(),
  isActive: z.boolean().optional(),
  isDiscontinued: z.boolean().optional(),
}).refine(
  (data) => {
    // Only validate if both prices are provided
    if (data.costPrice !== undefined && data.sellingPrice !== undefined) {
      return data.sellingPrice >= data.costPrice;
    }
    return true;
  },
  {
    message: 'Selling price must be greater than or equal to cost price',
    path: ['sellingPrice'],
  }
);

/**
 * Image upload validation schema
 */
export const imageUploadSchema = z.object({
  file: z
    .instanceof(File, { message: 'Please select a file' })
    .refine((file) => file.size <= 5 * 1024 * 1024, 'File size must be less than 5MB')
    .refine(
      (file) => ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type),
      'File must be an image (JPEG, PNG, WebP, or GIF)'
    ),
  isPrimary: z.boolean().optional(),
});

/**
 * Product search schema (for debounced search)
 */
export const productSearchSchema = z
  .object({
    q: z
      .string()
      .max(100, 'Search query must not exceed 100 characters')
      .optional(),
    motorcycleModel: z.string().optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional(),
  })
  // A motorcycle filter is a complete search on its own ("everything that fits
  // a Click 125i"), so the text is only required when no fitment was picked.
  .refine((data) => Boolean(data.q) || Boolean(data.motorcycleModel), {
    message: 'Enter a search term or pick a motorcycle model',
    path: ['q'],
  });

/**
 * Product list filter schema
 */
export const productFilterSchema = z.object({
  category: z.string().optional(),
  brand: z.string().optional(),
  motorcycleModel: z.string().optional(),
  active: z.enum(['true', 'false']).optional(),
  discontinued: z.enum(['true', 'false']).optional(),
  search: z.string().max(100).optional(),
  minPrice: z.number().min(0).optional(),
  maxPrice: z.number().min(0).optional(),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  sortBy: z.enum(['relevance', 'name', 'sellingPrice', 'costPrice', 'createdAt', 'updatedAt']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

/**
 * Type inference for form data
 */
export type CreateProductFormData = z.infer<typeof createProductSchema>;
export type UpdateProductFormData = z.infer<typeof updateProductSchema>;
export type ImageUploadFormData = z.infer<typeof imageUploadSchema>;
export type ProductSearchFormData = z.infer<typeof productSearchSchema>;
export type ProductFilterFormData = z.infer<typeof productFilterSchema>;
