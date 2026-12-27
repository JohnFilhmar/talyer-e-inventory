'use client';

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ShoppingCart,
  ArrowLeft,
  Plus,
  Minus,
  Trash2,
  User,
  Phone,
  Mail,
  MapPin,
  Calculator,
  Camera,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBranch, useBranches } from '@/hooks/useBranches';
import { useAllActiveProducts } from '@/hooks/useProducts';
import { buildPickerItems, type PickerItem } from '@/lib/sales/pickerItems';
import { PartsForSale } from '@/components/parts';
import { ProductPicker, QuantityInput } from '@/components/sales';
import { useStockByBranch } from '@/hooks/useStock';
import { useCreateSalesOrder } from '@/hooks/useSales';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import {
  PAYMENT_METHOD_OPTIONS,
  calculateOrderTotals,
  normalizePhoneNumber,
} from '@/types/sales';
import type { Stock, StockProduct } from '@/types/stock';
import { matchScannedCode } from '@/lib/scanner/matchScannedCode';
import type { CreateSalesOrderPayload } from '@/types/sales';
import { resolveBranchId } from '@/types/auth';
import type { PartPiece } from '@/types/part';

/**
 * Format currency in Philippine Peso
 */
function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
  }).format(amount);
}

// Type guard for populated stock product
function isStockProductPopulated(product: Stock['product']): product is StockProduct {
  return typeof product === 'object' && product !== null && '_id' in product;
}

/**
 * react-hook-form's `valueAsNumber` turns an emptied number input into NaN.
 * NaN fails `z.number()`, so clearing the tax box made the whole form fail
 * validation — silently, because these inputs render no error text. The sale
 * simply would not submit and nothing on screen said why.
 *
 * An empty numeric field on this screen always means zero.
 */
const numberFromInput = (value: unknown): number => {
  if (value === '' || value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

// Local item type for display (includes price info for calculations)
interface LocalOrderItem {
  product: string;
  productName: string;
  productSku: string;
  quantity: number;
  unitPrice: number;
  maxQuantity: number;
  discount: number;
  /** One of a kind and not in the catalogue, so there is never a second one. */
  unlistedPart?: boolean;
}

// Form schema for validation (flattened structure matching backend)
const formSchema = z.object({
  branch: z.string().min(1, 'Branch is required'),
  customer: z.object({
    name: z.string().min(1, 'Customer name is required'),
    phone: z.string().optional(),
    email: z.string().email('Invalid email').optional().or(z.literal('')),
    address: z.string().optional(),
  }),
  taxRate: z.number().min(0).max(100),
  discount: z.number().min(0),
  paymentMethod: z.enum(['cash', 'card', 'gcash', 'paymaya', 'bank-transfer']),
  amountPaid: z.number().min(0),
  notes: z.string().optional(),
});

type FormData = z.infer<typeof formSchema>;

/** What a sale is filed under when nobody gives a name. */
const DEFAULT_CUSTOMER_NAME = 'Walk-in Customer';
type PaymentMethodType = FormData['paymentMethod'];

/**
 * New Sale Page
 *
 * Form for creating a new sales order.
 * Includes product search, customer info, and payment details.
 */
export default function NewSalePage() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  
  const [scannerOpen, setScannerOpen] = useState(false);
  // Last scan outcome, shown under the scanner. Without it a scan that matches
  // nothing is completely silent and reads as the camera being broken.
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  // Local state for order items (with display info)
  const [orderItems, setOrderItems] = useState<LocalOrderItem[]>([]);

  // Customer details are collapsed by default. The overwhelming majority of
  // counter sales are anonymous cash sales, and four always-visible fields
  // pushed the payment controls below the fold on a tablet.
  const [customerOpen, setCustomerOpen] = useState(false);

  // Get user's branch or allow selection for admin
  const userBranchId = useMemo(() => {
    if (isAdmin() || !user?.branch) return undefined;
    return resolveBranchId(user.branch);
  }, [user, isAdmin]);

  // Fetch branches for admin selection
  const { data: branchesData, isLoading: branchesLoading } = useBranches();
  const branches = useMemo(() => branchesData?.data || [], [branchesData]);

  // Selected branch state (for admin users)
  const [selectedBranchId, setSelectedBranchId] = useState<string>(userBranchId || '');

  // Active branch ID (user's branch or admin-selected)
  const activeBranchId = userBranchId || selectedBranchId;

  // Fetch stock for the active branch
  const {
    data: branchStock,
    isLoading: stockLoading,
    error: stockError,
  } = useStockByBranch(activeBranchId);

  // An admin can let a branch sell without stock (a dry run). Then the picker
  // also offers products with none left and products the branch never stocked,
  // and quantities are not capped; the server takes stock below zero.
  const { data: activeBranch } = useBranch(activeBranchId || undefined);
  const sellWithoutStock = activeBranch?.settings?.allowNegativeStock === true;
  const { data: catalog } = useAllActiveProducts(sellWithoutStock);
  const pickerItems = useMemo(
    () => buildPickerItems(branchStock, catalog, sellWithoutStock),
    [branchStock, catalog, sellWithoutStock]
  );

  // Create order mutation
  const createOrderMutation = useCreateSalesOrder();

  // Form setup
  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      branch: activeBranchId,
      customer: {
        // Pre-filled so the counter is never blocked on typing a name for a
        // customer who is standing there paying cash. Overwritable, and still
        // required in the data so orders and invoices always show something.
        name: DEFAULT_CUSTOMER_NAME,
        phone: '',
        email: '',
        address: '',
      },
      // No tax by default. Tax is added on top of the branch selling price, so
      // a non-zero default silently marks up every sale — the cashier has to
      // notice and zero it, which is the wrong way round. Set it per sale when
      // a VAT receipt is actually being issued.
      taxRate: 0,
      discount: 0,
      paymentMethod: 'cash',
      amountPaid: 0,
      notes: '',
    },
  });

  // Watch form values for calculations
  const taxRate = useWatch({ control, name: 'taxRate', defaultValue: 0 }) || 0;
  const discount = useWatch({ control, name: 'discount', defaultValue: 0 }) || 0;
  const paymentMethod = useWatch({ control, name: 'paymentMethod', defaultValue: 'cash' });
  const amountPaid = useWatch({ control, name: 'amountPaid', defaultValue: 0 }) || 0;
  // Shown in the collapsed customer header, so closing the section never hides
  // who the sale is for.
  const customerName = useWatch({ control, name: 'customer.name' });
  // A name error must stay visible when the section is collapsed, or the form
  // refuses to submit with the reason hidden inside a closed panel.
  const customerNameError = errors.customer?.name?.message;

  // Update branch when activeBranchId changes
  useEffect(() => {
    if (activeBranchId) {
      setValue('branch', activeBranchId);
    }
  }, [activeBranchId, setValue]);

  // Calculate order totals from local items
  const orderTotals = useMemo(() => {
    const itemsForCalc = orderItems.map(item => ({
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: item.discount,
    }));
    return calculateOrderTotals(itemsForCalc, taxRate, discount);
  }, [orderItems, taxRate, discount]);

  // Calculate change
  const change = useMemo(() => {
    return Math.max(0, amountPaid - orderTotals.total);
  }, [amountPaid, orderTotals.total]);

  // Balance due
  const balanceDue = useMemo(() => {
    return Math.max(0, orderTotals.total - amountPaid);
  }, [amountPaid, orderTotals.total]);

  const quantityInCart = useCallback(
    (productId: string) => orderItems.find((item) => item.product === productId)?.quantity ?? 0,
    [orderItems]
  );

  // Adds one unit and says what happened, for the picker and scanner to show.
  const handleAddProduct = useCallback((stock: PickerItem): string => {
    const product = stock.product;
    // Selling without stock lifts the cap; the server lets stock go negative.
    const maxQuantity = sellWithoutStock ? Number.MAX_SAFE_INTEGER : stock.available;
    
    // Check if product already in items
    const existingIndex = orderItems.findIndex(
      (item) => item.product === product._id
    );

    if (existingIndex >= 0) {
      // Increase quantity if not exceeding available
      const currentQty = orderItems[existingIndex].quantity;
      if (currentQty >= maxQuantity) {
        return `All ${maxQuantity} available ${product.name} are already on this sale.`;
      }
      setOrderItems(prev => prev.map((item, idx) => 
        idx === existingIndex 
          ? { ...item, quantity: item.quantity + 1 }
          : item
      ));
      return `${product.name}: ${currentQty + 1} on this sale.`;
    }

    setOrderItems(prev => [...prev, {
      product: product._id,
      productName: product.name,
      productSku: product.sku,
      quantity: 1,
      unitPrice: stock.sellingPrice,
      maxQuantity,
      discount: 0,
    }]);
    return `Added ${product.name}.`;
  }, [orderItems, sellWithoutStock]);

  const handleAddPart = (piece: PartPiece) => {
    const { product } = piece;
    if (!product || quantityInCart(product) > 0) return;
    setOrderItems(prev => [...prev, {
      product,
      productName: `${piece.number} ${piece.description}`,
      productSku: piece.number,
      quantity: 1,
      unitPrice: piece.sellingPrice ?? 0,
      maxQuantity: 1,
      discount: 0,
      unlistedPart: true,
    }]);
  };

  // A scan puts a product on the sale once. Counting repeat scans turned a code
  // held in view, or scanned twice by mistake, into extra units; the quantity is
  // set by hand instead.
  const handleScannedProduct = useCallback((item: PickerItem): string => {
    const onSale = quantityInCart(item.product._id);
    return onSale > 0
      ? `${item.product.name} is already on this sale (${onSale}). Change its quantity below.`
      : handleAddProduct(item);
  }, [quantityInCart, handleAddProduct]);

  // Resolve a scanned barcode against the branch stock already loaded for the
  // picker. That list comes from the offline mirror when there is no
  // connection, so scanning keeps working offline — which is the point.
  const handleScan = useCallback((code: string) => {
    // Same rule as the server's /products/lookup: exact barcode, then SKU.
    const match = matchScannedCode(pickerItems, code, (item) => item.product);

    if (!match && stockLoading) {
      setScanFeedback('Products are still loading. Scan again in a moment.');
      return;
    }

    if (!match) {
      // Off the picker but stocked here means none left, which says more than "not found".
      const empty = matchScannedCode(branchStock ?? [], code, (stock) =>
        isStockProductPopulated(stock.product) ? stock.product : null
      );
      setScanFeedback(
        empty && isStockProductPopulated(empty.product)
          ? `${empty.product.name} is out of stock at this branch.`
          : `No product at this branch has barcode or SKU ${code}.`
      );
      return;
    }

    setScanFeedback(handleScannedProduct(match));
  }, [pickerItems, branchStock, stockLoading, handleScannedProduct]);

  // Handle quantity change
  const handleQuantityChange = useCallback((index: number, delta: number) => {
    setOrderItems(prev => {
      const item = prev[index];
      const newQuantity = item.quantity + delta;
      
      if (newQuantity < 1) {
        return prev.filter((_, idx) => idx !== index);
      } else if (newQuantity <= item.maxQuantity) {
        return prev.map((it, idx) => 
          idx === index ? { ...it, quantity: newQuantity } : it
        );
      }
      return prev;
    });
  }, []);

  // Handle item removal
  const handleRemoveItem = useCallback((index: number) => {
    setOrderItems(prev => prev.filter((_, idx) => idx !== index));
  }, []);

  // Handle form submission
  const handleFormSubmit = async (data: FormData) => {
    if (orderItems.length === 0) return;
    
    try {
      // Build the payload matching backend expectations
      // Note: unitPrice is NOT sent - backend fetches it from Stock.sellingPrice
      const payload: CreateSalesOrderPayload = {
        branch: data.branch,
        customer: {
          name: data.customer.name,
          phone: data.customer.phone ? normalizePhoneNumber(data.customer.phone) : undefined,
          email: data.customer.email || undefined,
          address: data.customer.address || undefined,
        },
        items: orderItems.map(item => ({
          product: item.product,
          quantity: item.quantity,
          discount: item.discount,
        })),
        taxRate: data.taxRate,
        discount: data.discount,
        paymentMethod: data.paymentMethod,
        amountPaid: data.amountPaid,
        notes: data.notes,
      };

      await createOrderMutation.mutateAsync({
        ...payload,
        needsConnection: orderItems.some(({ unlistedPart }) => unlistedPart),
      });
      
      // Navigate to sales list on success
      router.push('/sales');
    } catch (error) {
      console.error('Failed to create order:', error);
    }
  };

  // Quick pay buttons.
  //
  // Denominations *add* to whatever has been entered so far, so tendered cash
  // can be tallied the way it is actually handed over — two ₱100 notes is two
  // taps, not mental arithmetic then a manual edit. 'Exact' and 'Clear' set
  // an absolute value instead, since those are corrections rather than counts.
  const quickPayAmounts: Array<{ label: string; amount: number; mode: 'add' | 'set' }> = [
    { label: 'Exact', amount: orderTotals.total, mode: 'set' },
    { label: 'Clear', amount: 0, mode: 'set' },
    { label: '₱100', amount: 100, mode: 'add' },
    { label: '₱500', amount: 500, mode: 'add' },
    { label: '₱1000', amount: 1000, mode: 'add' },
    { label: '₱2000', amount: 2000, mode: 'add' },
  ];

  const applyQuickPay = (qa: { amount: number; mode: 'add' | 'set' }) => {
    const current = Number(getValues('amountPaid')) || 0;
    setValue('amountPaid', qa.mode === 'add' ? current + qa.amount : qa.amount, {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => router.back()}
          >
            <ArrowLeft className="w-4 h-4 mr-1" />
            Back
          </Button>
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 dark:bg-blue-900 rounded-lg">
              <ShoppingCart className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                New Sale
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Create a new sales order
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Error Alert */}
      {createOrderMutation.error && (
        <Alert variant="error">
          Failed to create order: {createOrderMutation.error.message}
        </Alert>
      )}

      <form onSubmit={handleSubmit(handleFormSubmit)}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Products & Customer */}
          <div className="lg:col-span-2 space-y-6">
            {/* Branch Selection (Admin only) */}
            {isAdmin() && (
              <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                <label htmlFor="sales-new-branch" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Branch <span className="text-red-500">*</span>
                </label>
                <select id="sales-new-branch"
                  value={selectedBranchId}
                  onChange={(e) => {
                    setSelectedBranchId(e.target.value);
                    // Clear items when branch changes
                    setOrderItems([]);
                  }}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  disabled={branchesLoading}
                >
                  <option value="">Select a branch</option>
                  {branches.map((branch) => (
                    <option key={branch._id} value={branch._id}>
                      {branch.name} ({branch.code})
                    </option>
                  ))}
                </select>
                {errors.branch && (
                  <p className="mt-1 text-sm text-red-600">{errors.branch.message}</p>
                )}
              </div>
            )}

            {/* Product Search & Selection */}
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
                Order Items
              </h3>

              {sellWithoutStock && (
                <Alert variant="warning" className="mb-3">
                  Selling without stock is on for this branch. Products with no stock can be sold,
                  and stock counts go below zero until restocked.
                </Alert>
              )}

              {/* Scan / search toggle. Scanning resolves against the same
                  branch stock the picker already holds, so it works offline. */}
              {activeBranchId && (
                <div className="mb-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setScannerOpen((open) => !open);
                      setScanFeedback(null);
                    }}
                  >
                    <Camera className="w-4 h-4 mr-1" />
                    {scannerOpen ? 'Close scanner' : 'Scan barcode'}
                  </Button>
                </div>
              )}

              {activeBranchId && scannerOpen && (
                <div className="mb-4">
                  <BarcodeScanner
                    onScan={handleScan}
                    onClose={() => setScannerOpen(false)}
                    hint="Hold a barcode inside the frame. Each product is added once; set its quantity in the list below."
                  />
                  {scanFeedback && (
                    <p className="mt-2 text-sm text-black" role="status" aria-live="polite">
                      {scanFeedback}
                    </p>
                  )}
                </div>
              )}

              {stockError && (
                <Alert variant="error" className="mb-3">
                  Products could not be loaded: {stockError.message}
                </Alert>
              )}
              {activeBranchId ? (
                <ProductPicker
                  key={activeBranchId}
                  items={pickerItems}
                  isLoading={stockLoading}
                  quantityInCart={quantityInCart}
                  onAdd={handleAddProduct}
                  onScan={handleScannedProduct}
                />
              ) : (
                <Alert variant="info" className="mb-4">
                  Please select a branch to search for products.
                </Alert>
              )}

              {activeBranchId && (
                <PartsForSale
                  branchId={activeBranchId}
                  isOnSale={(productId) => quantityInCart(productId) > 0}
                  onAdd={handleAddPart}
                />
              )}

              {/* Order Items List */}
              {orderItems.length > 0 ? (
                <div className="space-y-3">
                  {orderItems.map((item, index) => {
                    const itemTotal = item.quantity * item.unitPrice;
                    
                    return (
                      <div
                        key={`${item.product}-${index}`}
                        className="flex items-center gap-4 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg"
                      >
                        <div className="flex-1 min-w-0">
                          <p className={`font-medium text-gray-900 dark:text-gray-100 ${item.unlistedPart ? 'wrap-anywhere' : 'truncate'}`}>
                            {item.productName}
                          </p>
                          <p className="text-sm text-gray-500">
                            {item.unitPrice > 0 ? (
                              `${formatCurrency(item.unitPrice)} each`
                            ) : (
                              <span className="font-medium text-amber-600 dark:text-amber-400">
                                No price set at this branch. It will sell for ₱0.
                              </span>
                            )}
                          </p>
                        </div>
                        
                        {/* Quantity Controls */}
                        {!item.unlistedPart && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleQuantityChange(index, -1)}
                            aria-label={`One less ${item.productName}`}
                            className="p-1 rounded-lg bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <QuantityInput
                            value={item.quantity}
                            max={item.maxQuantity}
                            label={item.productName}
                            onChange={(quantity) => handleQuantityChange(index, quantity - item.quantity)}
                          />
                          <button
                            type="button"
                            onClick={() => handleQuantityChange(index, 1)}
                            aria-label={`One more ${item.productName}`}
                            className="p-1 rounded-lg bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600"
                            disabled={item.quantity >= item.maxQuantity}
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                        )}

                        {/* Item Total */}
                        <div className="w-24 text-right">
                          <span className="font-medium text-gray-900 dark:text-gray-100">
                            {formatCurrency(itemTotal)}
                          </span>
                        </div>

                        {/* Remove Button */}
                        <button aria-label="Remove item"
                          type="button"
                          onClick={() => handleRemoveItem(index)}
                          className="p-1 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <ShoppingCart className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No items added yet</p>
                  <p className="text-sm">Search and add products above</p>
                </div>
              )}

              {orderItems.length === 0 && (
                <p className="mt-2 text-sm text-amber-600">At least one item is required</p>
              )}
            </div>

            {/* Customer Information */}
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <button
                type="button"
                onClick={() => setCustomerOpen((open) => !open)}
                className="w-full flex items-center justify-between gap-3 text-left"
                aria-expanded={customerOpen}
              >
                <span className="min-w-0">
                  <span className="block text-lg font-semibold text-gray-900 dark:text-gray-100">
                    Customer
                  </span>
                  <span className="block text-sm text-gray-500 dark:text-gray-400 truncate">
                    {customerName?.trim() || DEFAULT_CUSTOMER_NAME}
                  </span>
                </span>
                <span className="flex items-center gap-1 shrink-0 text-sm font-medium text-blue-600 dark:text-blue-400">
                  {customerOpen ? 'Hide' : 'Add details'}
                  {customerOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {customerNameError && (
                <p className="mt-2 text-sm text-red-600">{customerNameError}</p>
              )}

              <div
                className={`grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 ${customerOpen ? '' : 'hidden'}`}
              >
                {/* Customer Name */}
                <div>
                  <label htmlFor="sales-new-name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    <User className="w-4 h-4 inline mr-1" />
                    Name <span className="text-red-500">*</span>
                  </label>
                  <input id="sales-new-name"
                    {...register('customer.name')}
                    type="text"
                    placeholder="Customer name"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  {errors.customer?.name && (
                    <p className="mt-1 text-sm text-red-600">{errors.customer.name.message}</p>
                  )}
                </div>

                {/* Phone */}
                <div>
                  <label htmlFor="sales-new-phone" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    <Phone className="w-4 h-4 inline mr-1" />
                    Phone
                  </label>
                  <div className="flex">
                    <span className="inline-flex items-center px-3 py-2 rounded-l-lg border border-r-0 border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-500 text-sm">
                      +63
                    </span>
                    <input id="sales-new-phone"
                      {...register('customer.phone')}
                      type="tel"
                      placeholder="9XXXXXXXXX"
                      maxLength={10}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-r-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    Enter 10 digits starting with 9 (e.g., 9171234567)
                  </p>
                  {errors.customer?.phone && (
                    <p className="mt-1 text-sm text-red-600">{errors.customer.phone.message}</p>
                  )}
                </div>

                {/* Email */}
                <div>
                  <label htmlFor="sales-new-email" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    <Mail className="w-4 h-4 inline mr-1" />
                    Email
                  </label>
                  <input id="sales-new-email"
                    {...register('customer.email')}
                    type="email"
                    placeholder="customer@example.com"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  {errors.customer?.email && (
                    <p className="mt-1 text-sm text-red-600">{errors.customer.email.message}</p>
                  )}
                </div>

                {/* Address */}
                <div>
                  <label htmlFor="sales-new-address" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    <MapPin className="w-4 h-4 inline mr-1" />
                    Address
                  </label>
                  <input id="sales-new-address"
                    {...register('customer.address')}
                    type="text"
                    placeholder="Customer address"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  {errors.customer?.address && (
                    <p className="mt-1 text-sm text-red-600">{errors.customer.address.message}</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column - Order Summary & Payment */}
          <div className="space-y-6">
            {/* Order Summary */}
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
                <Calculator className="w-5 h-5" />
                Order Summary
              </h3>

              <div className="space-y-3">
                {/* Subtotal */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Subtotal</span>
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {formatCurrency(orderTotals.subtotal)}
                  </span>
                </div>

                {/* Tax */}
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-gray-600 dark:text-gray-400">Tax</span>
                    <input
                      {...register('taxRate', { setValueAs: numberFromInput })}
                      aria-label="Tax rate in percent"
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      className="w-16 px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded text-xs text-center bg-white dark:bg-gray-800"
                    />
                    <span className="text-gray-500">%</span>
                  </div>
                  <span className="text-gray-900 dark:text-gray-100">
                    {formatCurrency(orderTotals.taxAmount)}
                  </span>
                </div>

                {/* Discount */}
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-gray-600 dark:text-gray-400">Discount</span>
                    <span className="text-gray-500">₱</span>
                    <input
                      {...register('discount', { setValueAs: numberFromInput })}
                      aria-label="Discount in pesos"
                      type="number"
                      step="0.01"
                      min="0"
                      className="w-20 sm:w-24 px-2 py-1.5 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-800"
                    />
                  </div>
                  <span className="whitespace-nowrap text-red-600 dark:text-red-400">
                    -{formatCurrency(discount)}
                  </span>
                </div>

                <hr className="border-gray-200 dark:border-gray-700" />

                {/* Total */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-lg font-semibold text-gray-900 dark:text-gray-100">Total</span>
                  <span className="text-2xl sm:text-3xl wrap-anywhere text-right font-bold tabular-nums text-blue-600 dark:text-blue-400">
                    {formatCurrency(orderTotals.total)}
                  </span>
                </div>
              </div>
            </div>

            {/* Payment */}
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
                Payment
              </h3>

              {/* Payment Method */}
              <div className="mb-4">
                <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Payment Method
                </p>
                {/* Two columns, not three: these are hit with a thumb, often
                    one-handed, and ~44px is the floor for a reliable tap. */}
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_METHOD_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setValue('paymentMethod', option.value as PaymentMethodType)}
                      className={`min-h-12 px-3 py-3 rounded-lg border-2 text-base font-semibold ${
                        paymentMethod === option.value
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-400'
                          : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount Paid */}
              <div className="mb-4">
                <label htmlFor="sales-new-amount-paid" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Amount Paid
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold text-gray-400 pointer-events-none">
                    ₱
                  </span>
                  <input id="sales-new-amount-paid"
                    {...register('amountPaid', { setValueAs: numberFromInput })}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    className="w-full pl-10 pr-4 py-3 border-2 border-gray-300 dark:border-gray-600 rounded-lg text-2xl font-bold tabular-nums bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="0.00"
                  />
                </div>
              </div>

              {/* Quick Pay Buttons */}
              <div className="grid grid-cols-3 gap-2 mb-4">
                {quickPayAmounts.map((qa) => (
                  <button
                    key={qa.label}
                    type="button"
                    onClick={() => applyQuickPay(qa)}
                    className="min-h-11 px-2 py-2 text-base font-semibold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/40"
                  >
                    {qa.label}
                  </button>
                ))}
              </div>

              {/* Balance / Change Display */}
              {/* The number the cashier reads out loud — sized to be legible
                  across a counter at arm's length. */}
              <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4">
                {change > 0 ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-base font-medium text-gray-600 dark:text-gray-400">
                      Change
                    </span>
                    <span className="text-3xl font-bold tabular-nums text-green-600 dark:text-green-400">
                      {formatCurrency(change)}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-base font-medium text-gray-600 dark:text-gray-400">
                      Balance Due
                    </span>
                    <span className={`text-3xl font-bold tabular-nums ${balanceDue > 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>
                      {formatCurrency(balanceDue)}
                    </span>
                  </div>
                )}

                {/* States what Create Order will actually do. The old screen
                    left every sale reading 'Pending' with no hint that a fully
                    paid one was finished, which is what made the status flow
                    look broken. */}
                <p className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 text-sm text-gray-600 dark:text-gray-400">
                  {orderItems.length === 0
                    ? 'Add an item to start the sale.'
                    : balanceDue === 0
                      ? 'Paid in full — this order completes immediately and stock is deducted.'
                      : amountPaid > 0
                        ? 'Partly paid — the order stays pending until the balance is settled.'
                        : 'Unpaid — the order stays pending and stock is only reserved.'}
                </p>
              </div>
            </div>

            {/* Submit Button */}
            <Button
              type="submit"
              className="w-full"
              size="lg"
              disabled={
                createOrderMutation.isPending ||
                orderItems.length === 0 ||
                !activeBranchId
              }
              isLoading={createOrderMutation.isPending}
            >
              <ShoppingCart className="w-5 h-5 mr-2" />
              Create Order
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
