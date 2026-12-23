'use client';

import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Package, X, Search, Camera } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui';
import { Alert } from '@/components/ui/Alert';
import { Spinner } from '@/components/ui/Spinner';
import { createStockSchema, type CreateStockFormData } from '@/utils/validators/stock';
import { useProductSearch, useProductLookup } from '@/hooks/useProducts';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useStockByProduct } from '@/hooks/useStock';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import type { Branch } from '@/types/branch';
import type { Supplier } from '@/types/supplier';
import type { ProductSearchResult } from '@/types/product';
import { BarcodeScanner } from '../scanner/BarcodeScanner';

/** What the form needs from a product, whether it was picked from search or scanned. */
type SelectedProduct = Pick<ProductSearchResult, '_id' | 'name' | 'sku' | 'sellingPrice'>;

interface AddStockModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: Branch[];
  suppliers: Supplier[];
  onSubmit: (data: CreateStockFormData) => Promise<void>;
  isLoading?: boolean;
  error?: Error | null;
  /**
   * Show the cost field and the cost-based summary. Admins only: the API
   * refuses a cost price from anyone else.
   */
  canSetCost?: boolean;
  /**
   * Locks the form to this product, as the product page's Add Stock to Branch
   * does: no product search, scanner or Change. Mount the modal when opening it.
   */
  product?: SelectedProduct;
}

/**
 * Format price in Philippine Peso
 */
function formatPrice(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
  }).format(amount);
}

/**
 * AddStockModal component
 * 
 * Modal for adding a product to stock at a specific branch.
 * Creates a new stock record or updates existing if product+branch exists.
 */
export const AddStockModal: React.FC<AddStockModalProps> = ({
  isOpen,
  onClose,
  branches,
  suppliers,
  onSubmit,
  isLoading = false,
  error,
  canSetCost = false,
  product,
}) => {
  // Product search state
  const [productSearch, setProductSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<SelectedProduct | null>(product ?? null);
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [scanLookupPending, setScanLookupPending] = React.useState(false);
  // The same exact barcode-then-SKU lookup the quick scan panel uses.
  const { mutateAsync: lookupCode } = useProductLookup();
  // AddStockModal is rendered unconditionally by its parent, so closing it or
  // toggling the scanner never unmounts this component and a lookup from an
  // earlier scan can still resolve afterward. Bumping this on every
  // toggle/close lets onScan recognise its own response as stale and refuse
  // to write state on top of whatever the user did next.
  const scanGenerationRef = React.useRef(0);
  const productSearchRef = React.useRef<HTMLDivElement>(null);
  const hideProductDropdown = React.useCallback(() => setShowProductDropdown(false), []);
  useClickOutside(productSearchRef, showProductDropdown, hideProductDropdown);

  // Use debounced product search
  const { data: searchResults, isLoading: searchLoading } = useProductSearch(
    productSearch,
    10
  );

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<CreateStockFormData>({
    resolver: zodResolver(createStockSchema),
    defaultValues: {
      product: product?._id ?? '',
      branch: '',
      quantity: 1,
      costPrice: 0,
      sellingPrice: product?.sellingPrice ?? 0,
      reorderPoint: 10,
      reorderQuantity: 20,
      supplier: '',
      location: '',
    },
  });

  // Watch form values for calculations
  const quantity = watch('quantity');
  const costPrice = watch('costPrice');
  const sellingPrice = watch('sellingPrice');

  // What the chosen branch already holds of this product. There is one stock
  // row per product per branch, so adding stock here tops that row up.
  const branchId = watch('branch');
  const { data: productStock, isLoading: stockLoading } = useStockByProduct(
    isOpen && branchId ? selectedProduct?._id : undefined
  );
  const existingRow = productStock?.branches.find((row) => row.branch?._id === branchId);
  const hasPrice = (existingRow?.sellingPrice ?? 0) > 0;
  const { _id: existingId, sellingPrice: existingPrice, costPrice: existingCost } = existingRow ?? {};
  const cataloguePrice = selectedProduct?.sellingPrice || 0;
  // Start from what the branch has, so topping up does not write blanks over it.
  const filledFromRowRef = React.useRef(false);
  useEffect(() => {
    if (!existingId && !filledFromRowRef.current) return;
    filledFromRowRef.current = Boolean(existingId);
    setValue('sellingPrice', existingPrice || cataloguePrice);
    setValue('costPrice', existingCost ?? 0);
  }, [existingId, existingPrice, existingCost, cataloguePrice, setValue]);

  // Calculate totals
  const totalCost = (quantity || 0) * (costPrice || 0);
  const profitMargin = sellingPrice && costPrice && costPrice > 0
    ? ((sellingPrice - costPrice) / costPrice * 100).toFixed(1)
    : '0';

  // Every open and close of the scanner goes through here, so none of them can
  // forget to neutralise an in-flight lookup.
  const toggleScanner = React.useCallback((open: boolean) => {
    scanGenerationRef.current += 1;
    setScanLookupPending(false);
    setScanFeedback(null);
    setScannerOpen(open);
  }, []);
  const closeScanner = React.useCallback(() => toggleScanner(false), [toggleScanner]);

  // Reset form when modal closes
  useEffect(() => {
    if (!isOpen) {
      reset();
      setProductSearch('');
      setSelectedProduct(product ?? null);
      setShowProductDropdown(false);
      closeScanner();
    }
  }, [isOpen, reset, closeScanner, product]);

  // Handle product selection
  const handleSelectProduct = (product: SelectedProduct) => {
    setSelectedProduct(product);
    setValue('product', product._id);
    // Pre-fill selling price from product if available
    if (product.sellingPrice) {
      setValue('sellingPrice', product.sellingPrice);
    }
    setProductSearch('');
    setShowProductDropdown(false);
  };

  // Handle form submission
  const handleFormSubmit = async (data: CreateStockFormData) => {
    try {
      await onSubmit(data);
      onClose();
    } catch {
      // Error handled by mutation state
    }
  };

  // Filter out empty supplier value
  const handleBeforeSubmit = (data: CreateStockFormData) => {
    const cleanedData = {
      ...data,
      supplier: data.supplier || undefined,
      location: data.location || undefined,
      // An existing row keeps its own reorder settings; the fields are hidden.
      ...(existingRow && { reorderPoint: undefined, reorderQuantity: undefined }),
    };
    return handleFormSubmit(cleanedData);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg">
      <div className="p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
              <Package className="w-6 h-6 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                Add Stock
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Add a product to branch inventory
              </p>
            </div>
          </div>
          <button aria-label="Close"
            onClick={onClose}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Error Display */}
        {error && (
          <Alert variant="error" className="mb-4">
            {error.message}
          </Alert>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit(handleBeforeSubmit)} className="space-y-4">
          {/* Product Search */}
          <div>
            <label htmlFor="add-stock-modal-product" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Product <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center justify-between gap-2 mb-2">

              {selectedProduct ? (
                <div className="flex-1 min-w-0 flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {selectedProduct.name}
                    </p>
                    <p className="text-sm text-gray-500">SKU: {selectedProduct.sku}</p>
                  </div>
                  {!product && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(null);
                        setValue('product', '');
                      }}
                      className="text-sm text-red-600 hover:text-red-700"
                    >
                      Change
                    </button>
                  )}
                </div>
              ) : (
                <div ref={productSearchRef} className="relative flex-1 min-w-0">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                  <input id="add-stock-modal-product"
                    type="text"
                    value={productSearch}
                    onChange={(e) => {
                      setProductSearch(e.target.value);
                      setShowProductDropdown(true);
                    }}
                    onFocus={() => setShowProductDropdown(true)}
                    placeholder="Search by product name or SKU..."
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
                  />
                  
                  {/* Search Results Dropdown */}
                  {showProductDropdown && productSearch.length >= 2 && (
                    <div className="absolute z-10 w-full mt-1 bg-white dark:bg-gray-900 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 max-h-60 overflow-auto">
                      {searchLoading ? (
                        <div className="p-4 text-center">
                          <Spinner size="sm" />
                          <span className="ml-2 text-gray-500">Searching...</span>
                        </div>
                      ) : searchResults && searchResults.length > 0 ? (
                        searchResults.map((product) => (
                          <button
                            key={product._id}
                            type="button"
                            onClick={() => handleSelectProduct(product)}
                            className="w-full px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800 last:border-0"
                          >
                            <p className="font-medium text-gray-900 dark:text-gray-100">
                              {product.name}
                            </p>
                            <p className="text-sm text-gray-500">
                              SKU: {product.sku}
                              {product.sellingPrice && ` • Price: ${formatPrice(product.sellingPrice)}`}
                            </p>
                          </button>
                        ))
                      ) : (
                        <div className="p-4 text-center text-gray-500">
                          No products found
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {!product && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => toggleScanner(!scannerOpen)}
                  disabled={searchLoading}
                  className="shrink-0"
                >
                  <Camera className="w-4 h-4 mr-1" />
                  {scannerOpen ? 'Close scanner' : 'Scan barcode'}
                </Button>
              )}

            </div>

            {scannerOpen && (
              <div className="mb-4">
                <BarcodeScanner
                  onScan={async (value) => {
                    if (scanLookupPending) return;
                    setScanLookupPending(true);
                    setScanFeedback('Looking up barcode...');
                    // Captured before awaiting anything. If a toggle or close bumps
                    // scanGenerationRef while this lookup is in flight, the comparisons
                    // below recognise this response as stale and skip every state write.
                    const generation = scanGenerationRef.current;

                    try {
                      // Exact barcode, then SKU, among active products: the rule every
                      // scanner in the app follows. Fuzzy search is for typing; given a
                      // scan it returned several near matches and selected none.
                      const { product } = await lookupCode(value);
                      if (generation !== scanGenerationRef.current) return;
                      handleSelectProduct(product);
                      closeScanner();
                    } catch (cause) {
                      if (generation !== scanGenerationRef.current) return;
                      // Stay open: the usual cause is a misread, and the scanner reports the
                      // same code again only after its cooldown, so this does not loop fast.
                      setScanFeedback(apiErrorMessage(cause, `No product found for barcode ${value}`));
                    } finally {
                      if (generation === scanGenerationRef.current) {
                        setScanLookupPending(false);
                      }
                    }
                  }}
                  onClose={closeScanner}
                  hint="Hold the product barcode inside the frame. The matching product is selected and the scanner closes."
                />
                {scanFeedback && (
                  <p
                    className="mt-2 text-sm text-black dark:text-gray-100"
                    role="status"
                    aria-live="polite"
                  >
                    {scanFeedback}
                  </p>
                )}
              </div>
            )}
            <input type="hidden" {...register('product')} />
            {errors.product && (
              <p className="mt-1 text-sm text-red-500">{errors.product.message}</p>
            )}
          </div>

          {/* Branch Selection */}
          <div>
            <label htmlFor="add-stock-modal-branch" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Branch <span className="text-red-500">*</span>
            </label>
            <select id="add-stock-modal-branch"
              {...register('branch')}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
            >
              <option value="">Select a branch</option>
              {branches.map((branch) => (
                <option key={branch._id} value={branch._id}>
                  {branch.name} ({branch.code})
                </option>
              ))}
            </select>
            {errors.branch && (
              <p className="mt-1 text-sm text-red-500">{errors.branch.message}</p>
            )}
          </div>

          {/* Quantity & Location */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="add-stock-modal-quantity" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Quantity <span className="text-red-500">*</span>
              </label>
              <input id="add-stock-modal-quantity"
                type="number"
                {...register('quantity', { valueAsNumber: true })}
                min={1}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
              />
              {errors.quantity && (
                <p className="mt-1 text-sm text-red-500">{errors.quantity.message}</p>
              )}
            </div>
            <div>
              <label htmlFor="add-stock-modal-location" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Location (optional)
              </label>
              <input id="add-stock-modal-location"
                type="text"
                {...register('location')}
                placeholder="e.g., Aisle 3, Shelf B"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
              />
            </div>
          </div>

          {/* Pricing. Cost is for admins only; anyone else's new stock row
              takes the product's cost on the server. */}
          <div className={`grid grid-cols-1 gap-4 ${canSetCost ? 'md:grid-cols-2' : ''}`}>
            {canSetCost && (
            <div>
              <label htmlFor="add-stock-modal-cost-price" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Cost Price (₱) <span className="text-red-500">*</span>
              </label>
              <input id="add-stock-modal-cost-price"
                type="number"
                {...register('costPrice', { valueAsNumber: true })}
                min={0}
                step={0.01}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
              />
              {errors.costPrice && (
                <p className="mt-1 text-sm text-red-500">{errors.costPrice.message}</p>
              )}
            </div>
            )}
            <div>
              {hasPrice ? (
                <>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Selling Price</p>
                  <p className="py-2 text-lg font-bold text-black dark:text-gray-100">
                    {formatPrice(existingPrice ?? 0)}
                  </p>
                  <p className="text-xs text-gray-500">
                    This branch already has a price. To change it, edit the price in the stock list.
                  </p>
                </>
              ) : (
                <>
                  <label
                    htmlFor="add-stock-selling-price"
                    className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                  >
                    Selling Price (₱) <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="add-stock-selling-price"
                    type="number"
                    {...register('sellingPrice', { valueAsNumber: true })}
                    min={0}
                    step={0.01}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
                  />
                </>
              )}
              {errors.sellingPrice && (
                <p className="mt-1 text-sm text-red-500">{errors.sellingPrice.message}</p>
              )}
            </div>
          </div>

          {/* Reorder settings, for a branch's first stock of this product only */}
          {!existingRow && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="add-stock-modal-reorder-point" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Reorder Point
              </label>
              <input id="add-stock-modal-reorder-point"
                type="number"
                {...register('reorderPoint', { valueAsNumber: true })}
                min={0}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
              />
              <p className="mt-1 text-xs text-gray-500">Alert when stock falls below this</p>
            </div>
            <div>
              <label htmlFor="add-stock-modal-reorder-quantity" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Reorder Quantity
              </label>
              <input id="add-stock-modal-reorder-quantity"
                type="number"
                {...register('reorderQuantity', { valueAsNumber: true })}
                min={1}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
              />
              <p className="mt-1 text-xs text-gray-500">Suggested order quantity</p>
            </div>
          </div>
          )}

          {/* Supplier */}
          <div>
            <label htmlFor="add-stock-modal-supplier" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Supplier (optional)
            </label>
            <select id="add-stock-modal-supplier"
              {...register('supplier')}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
            >
              <option value="">No supplier</option>
              {suppliers.map((supplier) => (
                <option key={supplier._id} value={supplier._id}>
                  {supplier.name} {supplier.code && `(${supplier.code})`}
                </option>
              ))}
            </select>
          </div>

          {/* Summary: cost-based, so admins only */}
          {selectedProduct && canSetCost && (
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 space-y-2">
              <h4 className="font-medium text-gray-900 dark:text-gray-100">Summary</h4>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Total Cost:</span>
                <span className="font-medium">{formatPrice(totalCost)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Profit Margin:</span>
                <span className={`font-medium ${Number(profitMargin) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {profitMargin}%
                </span>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              className="flex-1"
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1"
              disabled={isLoading || !selectedProduct || stockLoading}
            >
              {isLoading ? 'Adding...' : 'Add Stock'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
};

export default AddStockModal;
