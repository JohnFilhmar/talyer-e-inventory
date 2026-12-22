/**
 * Product types for Frontend Phase 3
 * Matches backend Product model schema
 */

import type { Category } from './category';
import type { ProductMotorcycleModel } from './motorcycleModel';

/**
 * Product image subdocument
 */
export interface ProductImage {
  _id: string;
  url: string;
  isPrimary: boolean;
  /** The id the uploading client sent; used to recognise its own upload. */
  clientUploadId?: string;
}

/**
 * Product specifications - strongly typed common fields
 */
export interface ProductSpecifications {
  weight?: number;
  /**
   * Unset means kg. `''` appears only in payloads, where the edit form uses it
   * to clear a unit; the API stores it as unset and never returns it. The same
   * holds for `volumeUnit` and `dimensionsUnit`.
   */
  weightUnit?: 'kg' | 'g' | '';
  /** Liquids: oils, fluids, coolants, sprays. */
  volume?: number;
  volumeUnit?: 'ml' | 'L' | 'fl oz' | 'qt' | 'gal' | '';
  dimensions?: {
    length?: number;
    width?: number;
    height?: number;
  };
  /** Unset means cm. */
  dimensionsUnit?: 'cm' | 'mm' | 'in' | '';
  /** Tire "110/70-17", bearing "6200", chain "428H-110L", sprocket "14T". */
  size?: string;
  /** Oil grade, e.g. "10W-40". */
  viscosity?: string;
  color?: string;
  material?: string;
  warranty?: string;
  origin?: string;
  [key: string]: string | number | { length?: number; width?: number; height?: number } | undefined;
}

/**
 * Category reference in product (populated)
 */
export interface ProductCategory {
  _id: string;
  name: string;
  code: string;
  color?: string;
}

/**
 * Main Product interface matching backend model
 */
export interface Product {
  _id: string;
  sku: string;
  name: string;
  description?: string;
  category: ProductCategory | string;
  brand?: string;
  /**
   * The manufacturer's designation for the part itself (e.g. "45120-KVB-901").
   * Named `productModel`, never `model`, so it is never confused with
   * `motorcycleModels` — what the part *fits*.
   */
  productModel?: string;
  /** The motorcycles this part fits. Populated on every product read. */
  motorcycleModels?: Array<ProductMotorcycleModel | string>;
  /** Admins only: the API strips cost from every response sent to other roles. */
  costPrice?: number;
  sellingPrice: number;
  barcode?: string;
  images: ProductImage[];
  specifications?: ProductSpecifications;
  isActive: boolean;
  isDiscontinued: boolean;
  tags: string[];
  /** Virtual field - URL of primary image */
  primaryImage?: string;
  /** Virtual field - calculated profit margin percentage */
  profitMargin: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Image input for product creation (URL-based, legacy)
 */
export interface ProductImageInput {
  url: string;
  isPrimary?: boolean;
}

/**
 * Payload for creating a new product
 */
export interface CreateProductPayload {
  sku?: string;
  name: string;
  description?: string;
  category: string;
  brand?: string;
  productModel?: string;
  /** Motorcycle model ids */
  motorcycleModels?: string[];
  costPrice: number;
  sellingPrice: number;
  barcode?: string;
  images?: ProductImageInput[];
  specifications?: ProductSpecifications;
  tags?: string[];
  /**
   * Create even though a product with the same name already exists. Without it
   * the API answers 409 with a `DUPLICATE_PRODUCT_NAME` error naming the twin.
   */
  allowDuplicateName?: boolean;
}

/**
 * Payload for updating a product
 */
export interface UpdateProductPayload {
  sku?: string;
  name?: string;
  description?: string;
  category?: string;
  brand?: string;
  productModel?: string;
  /** Motorcycle model ids. An empty array clears the fitment list. */
  motorcycleModels?: string[];
  costPrice?: number;
  sellingPrice?: number;
  barcode?: string;
  images?: ProductImageInput[];
  specifications?: ProductSpecifications;
  tags?: string[];
  isActive?: boolean;
  isDiscontinued?: boolean;
}

/**
 * Query parameters for product list endpoint
 */
export interface ProductListParams {
  category?: string;
  brand?: string;
  /**
   * Comma-joined motorcycle model ids. Matches products fitting ANY of them —
   * a customer with two bikes wants parts for either, not only the parts that
   * happen to fit both.
   *
   * Comma-joined rather than an array because axios serialises arrays as
   * `key[]=a&key[]=b`, which Express parses under the literal key `key[]`.
   */
  motorcycleModel?: string;
  active?: string;
  discontinued?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  limit?: number;
  /** `relevance` ranks by closeness to `search` (best first when ascending); without a search the API sorts by name. */
  sortBy?: 'relevance' | 'name' | 'sellingPrice' | 'costPrice' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}

/**
 * Search query parameters
 */
export interface ProductSearchParams {
  /** Optional when `motorcycleModel` is given — a fitment is a search on its own. */
  q?: string;
  /** Comma-joined motorcycle model ids */
  motorcycleModel?: string;
  limit?: number;
}

/**
 * Response from product search endpoint
 */
export interface ProductSearchResult {
  _id: string;
  sku: string;
  name: string;
  brand?: string;
  productModel?: string;
  sellingPrice: number;
  images: ProductImage[];
  category: ProductCategory;
  motorcycleModels?: Array<ProductMotorcycleModel | string>;
}

/** An active product as GET /products/sellable lists it: only what selling needs. */
export type SellableProduct = Pick<
  Product,
  '_id' | 'name' | 'sku' | 'sellingPrice' | 'barcode' | 'brand' | 'productModel' | 'motorcycleModels'
>;

/**
 * Image upload response
 */
export interface ImageUploadResponse {
  url: string;
  filename: string;
  size: number;
}

/**
 * Type guard to check if category is populated
 */
export function isPopulatedCategory(
  category: ProductCategory | string | undefined
): category is ProductCategory {
  return category !== undefined && typeof category === 'object' && '_id' in category;
}

/**
 * Calculate profit margin from cost and selling price
 */
export function calculateProfitMargin(costPrice: number, sellingPrice: number): number {
  if (costPrice === 0) return 0;
  return Math.round(((sellingPrice - costPrice) / costPrice) * 100 * 100) / 100;
}

/** One branch's stock in a quick-scan lookup. `costPrice` is present for admins only. */
export interface ProductLookupBranchStock {
  branchId: string;
  branchName: string;
  branchCode: string;
  quantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  reorderPoint: number;
  sellingPrice: number;
  location: string | null;
  costPrice?: number;
}

/**
 * `GET /products/lookup` response: the active product a scanned barcode or SKU
 * belongs to. The API shapes it per role: `costPrice` and `profitMargin` reach
 * admins only, and non-admins get their own branch's stock only (`scope: 'branch'`).
 */
export interface ProductLookupResult {
  matchedBy: 'barcode' | 'sku';
  product: {
    _id: string;
    sku: string;
    name: string;
    brand: string | null;
    productModel: string | null;
    barcode: string | null;
    category: { name: string; color: string | null } | null;
    image: string | null;
    sellingPrice: number;
    specifications: ProductSpecifications;
    fits: string[];
    costPrice?: number;
    profitMargin?: number;
  };
  stock: {
    scope: 'all' | 'branch';
    totalAvailable: number;
    branches: ProductLookupBranchStock[];
  };
}
