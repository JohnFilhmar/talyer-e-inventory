import apiClient, { isNetworkError } from '@/lib/apiClient';
import { downscaleImage } from '@/lib/imageDownscale';
import { WHOLE_LIST_TIMEOUT_MS } from './readAllPages';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  Product,
  ProductImage,
  CreateProductPayload,
  UpdateProductPayload,
  ProductListParams,
  ProductSearchParams,
  ProductSearchResult,
  ProductLookupResult,
  SellableProduct,
} from '@/types/product';

/**
 * How long an image upload may take before the client gives up.
 *
 * Deliberately far above the 15s default on `apiClient`: that default suits a
 * small JSON round trip, but applying it to a multi-megabyte multipart body
 * made uploads fail with "timeout of 15000ms exceeded" whenever mobile upstream
 * dipped below ~1.6 Mbit/s.
 */
const UPLOAD_TIMEOUT_MS = 60000;

/**
 * One upload id per photo, reused when the same File is sent again. The server
 * keeps the first image for an id and answers a repeat with it, so a retry of a
 * photo whose first attempt landed unnoticed cannot add a second copy.
 */
const uploadIds = new WeakMap<File, string>();

const uploadIdFor = (file: File): string => {
  const existing = uploadIds.get(file);
  if (existing) return existing;
  const id = crypto.randomUUID();
  uploadIds.set(file, id);
  return id;
};

/**
 * Product service
 * Handles all product-related API calls
 */
export const productService = {
  /**
   * Get all products with pagination and filters
   * @param params - Filter and pagination parameters
   */
  async getAll(params: ProductListParams = {}): Promise<PaginatedResponse<Product>> {
    const { data } = await apiClient.get<ApiResponse<Product[]>>('/products', {
      params,
    });

    return {
      data: data.data ?? [],
      pagination: data.pagination,
    };
  },

  /**
   * Every active product in one request, with what selling needs. For the New
   * Sale picker at a branch that sells without stock.
   */
  async getAllActive(): Promise<SellableProduct[]> {
    const { data } = await apiClient.get<ApiResponse<SellableProduct[]>>('/products/sellable', {
      timeout: WHOLE_LIST_TIMEOUT_MS,
    });
    if (!data.success) {
      throw new Error(data.message ?? 'Failed to fetch products');
    }
    return data.data ?? [];
  },

  /**
   * Get a single product by ID
   * @param id - Product ID
   */
  async getById(id: string): Promise<Product> {
    const { data } = await apiClient.get<ApiResponse<Product>>(`/products/${id}`);

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to fetch product');
    }

    return data.data;
  },

  /**
   * Search products (quick search endpoint)
   * @param params - Search query and limit
   */
  /**
   * Find the active product a scanned barcode or SKU belongs to, for the
   * quick-scan panel. Rejects with the API's 404 when nothing active matches.
   */
  async lookup(code: string): Promise<ProductLookupResult> {
    const { data } = await apiClient.get<ApiResponse<ProductLookupResult>>('/products/lookup', {
      params: { code },
    });

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Product not found');
    }

    return data.data;
  },

  async search(params: ProductSearchParams): Promise<ProductSearchResult[]> {
    const { data } = await apiClient.get<ApiResponse<ProductSearchResult[]>>(
      '/products/search',
      { params }
    );

    if (!data.success) {
      throw new Error(data.message ?? 'Failed to search products');
    }

    return data.data ?? [];
  },

  /**
   * Create a new product (admin only)
   * @param payload - Product data
   */
  async create(payload: CreateProductPayload): Promise<Product> {
    const { data } = await apiClient.post<ApiResponse<Product>>('/products', payload);

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to create product');
    }

    return data.data;
  },

  /**
   * Update an existing product (admin only)
   * @param id - Product ID
   * @param payload - Updated product data
   */
  async update(id: string, payload: UpdateProductPayload): Promise<Product> {
    const { data } = await apiClient.put<ApiResponse<Product>>(
      `/products/${id}`,
      payload
    );

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to update product');
    }

    return data.data;
  },

  /**
   * Delete a product (soft delete, admin only)
   * @param id - Product ID
   */
  async delete(id: string): Promise<void> {
    const { data } = await apiClient.delete<ApiResponse<null>>(`/products/${id}`);

    if (!data.success) {
      throw new Error(data.message ?? 'Failed to delete product');
    }
  },

  /**
   * Restore an archived product (admin only).
   *
   * Clears both flags that delete sets — isActive and isDiscontinued — so the
   * product returns to the catalog and can be stocked again.
   */
  async restore(id: string): Promise<Product> {
    const { data } = await apiClient.patch<ApiResponse<Product>>(
      `/products/${id}/restore`
    );

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to restore product');
    }

    return data.data;
  },

  /**
   * Upload an image to a product (admin only)
   * Uses FormData for file upload with server-side compression
   * @param productId - Product ID
   * @param file - Image file to upload
   * @param isPrimary - Whether this should be the primary image
   */
  async uploadImage(
    productId: string,
    file: File,
    isPrimary = false
  ): Promise<ProductImage> {
    // Shrunk here rather than in each of the three image UIs, so every upload
    // path gets it. A 12MP phone photo goes from ~9MB to a couple of hundred
    // KB, which is the difference between finishing instantly and exceeding the
    // request timeout on mobile upstream. The server still resizes and
    // re-encodes; this only stops the wasted bytes crossing the wire.
    const upload = await downscaleImage(file);
    const clientUploadId = uploadIdFor(file);

    const formData = new FormData();
    formData.append('image', upload);
    formData.append('isPrimary', String(isPrimary));
    formData.append('clientUploadId', clientUploadId);

    let data: ApiResponse<ProductImage>;
    try {
      ({ data } = await apiClient.post<ApiResponse<ProductImage>>(
        `/products/${productId}/images`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
          // The client's 15s default is sized for JSON calls. An upload is a
          // sustained transfer whose duration depends on the connection, and the
          // shop runs on mobile data. This is the backstop for the case where
          // downscaling was skipped (an unsupported browser) or the link is very
          // slow, not the primary fix.
          timeout: UPLOAD_TIMEOUT_MS,
        }
      ));
    } catch (cause) {
      // On a weak link the phone can give up after the server has saved the
      // image. Before reporting a failure, ask whether this upload landed.
      if (!isNetworkError(cause)) throw cause;
      const landed = await productService
        .getById(productId)
        .then((product) => product.images.find((image) => image.clientUploadId === clientUploadId))
        .catch(() => undefined);
      if (landed) return landed;
      throw cause;
    }

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to upload image');
    }

    return data.data;
  },

  /**
   * Add an image by URL (legacy method)
   * @param productId - Product ID
   * @param url - Image URL
   * @param isPrimary - Whether this should be the primary image
   */
  async addImageByUrl(
    productId: string,
    url: string,
    isPrimary = false
  ): Promise<ProductImage> {
    const { data } = await apiClient.post<ApiResponse<ProductImage>>(
      `/products/${productId}/images/url`,
      { url, isPrimary }
    );

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to add image');
    }

    return data.data;
  },

  /**
   * Delete an image from a product (admin only)
   * @param productId - Product ID
   * @param imageId - Image ID to delete
   */
  async deleteImage(productId: string, imageId: string): Promise<void> {
    const { data } = await apiClient.delete<ApiResponse<null>>(
      `/products/${productId}/images/${imageId}`
    );

    if (!data.success) {
      throw new Error(data.message ?? 'Failed to delete image');
    }
  },

  /**
   * Set an image as primary
   * This is done by updating the product with modified images array
   * @param productId - Product ID  
   * @param imageId - Image ID to set as primary
   * @param currentImages - Current images array
   */
  async setImageAsPrimary(
    productId: string,
    imageId: string,
    currentImages: ProductImage[]
  ): Promise<Product> {
    const updatedImages = currentImages.map((img) => ({
      url: img.url,
      isPrimary: img._id === imageId,
    }));

    return productService.update(productId, { images: updatedImages });
  },
};
