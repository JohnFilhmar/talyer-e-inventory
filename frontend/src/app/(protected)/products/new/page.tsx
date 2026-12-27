'use client';

import React, { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { isAxiosError } from 'axios';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Save, TrendingUp, X, Plus, ScanLine } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import {
  useProduct,
  useCreateProduct,
  useUpdateProduct,
  useUploadProductImage,
} from '@/hooks/useProducts';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import { ProductImagePicker } from '@/components/products/ProductImagePicker';
import { MotorcycleModelPicker } from '@/components/motorcycle-models';
import { useActiveCategories } from '@/hooks/useCategories';
import { Input } from '@/components/ui/Input';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { SpecUnitSelect } from '@/components/products/SpecUnitSelect';
import { Combobox, type ComboboxOption } from '@/components/ui/Combobox';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { Spinner } from '@/components/ui/Spinner';
import { CollapsibleSection } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import { createProductSchema, updateProductSchema, type CreateProductFormData, type UpdateProductFormData, SPEC_UNITS } from '@/utils/validators/product';
import { calculateProfitMargin } from '@/types/product';
import {
  isPopulatedMotorcycleModel,
  motorcycleModelId,
  motorcycleModelLabel,
} from '@/types/motorcycleModel';

interface ProductFormProps {
  mode: 'create' | 'edit';
  productId?: string;
}

interface ExistingProduct {
  productId: string;
  sku: string;
  name: string;
}

// The API refuses a create whose name matches an existing product with a 409
// and one `DUPLICATE_PRODUCT_NAME` error describing that product.
function duplicateFrom(cause: unknown): ExistingProduct | null {
  if (!isAxiosError(cause) || cause.response?.status !== 409) return null;
  const body: unknown = cause.response.data;
  if (typeof body !== 'object' || body === null || !('errors' in body) || !Array.isArray(body.errors)) return null;
  const first: unknown = body.errors[0];
  if (typeof first !== 'object' || first === null) return null;
  const { code, productId, sku, name } = first as Record<string, unknown>;
  if (code !== 'DUPLICATE_PRODUCT_NAME' || typeof productId !== 'string') return null;
  return { productId, sku: String(sku ?? ''), name: String(name ?? '') };
}

/**
 * ProductForm component
 * 
 * Shared form for creating and editing products
 * Features:
 * - Real-time profit margin calculation
 * - Category dropdown
 * - Tag management
 * - Specifications fields
 */
function ProductForm({ mode, productId }: ProductFormProps) {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const isEditing = mode === 'edit';

  // Fetch product for editing
  const { data: product, isLoading: productLoading, error: productError } = useProduct(
    isEditing ? productId : undefined
  );

  // Fetch categories for dropdown
  const { data: categories, isLoading: categoriesLoading } = useActiveCategories();

  // Categories are a flat list here rather than the indented tree the old
  // select showed — the combobox filters by substring, so hierarchy is not what
  // the user navigates by any more.
  const categoryOptions = useMemo<ComboboxOption[]>(
    () => (categories ?? []).map((cat) => ({ value: cat._id, label: cat.name })),
    [categories]
  );

  // Mutations
  const createMutation = useCreateProduct();
  const updateMutation = useUpdateProduct();
  const uploadImageMutation = useUploadProductImage();

  // Scanning fills the barcode field instead of the user reading 13 digits off a
  // label and typing them. A misread digit here is worse than at the counter:
  // it is baked into the catalog and every later scan of the real product misses.
  const [scannerOpen, setScannerOpen] = React.useState(false);
  const [pendingImages, setPendingImages] = React.useState<File[]>([]);
  const [imageError, setImageError] = React.useState<string | null>(null);

  const { show } = useToast();
  // The user's only handle on the record they just made, since the form does
  // not navigate to it any more. Persists until the next submit or dismissal.
  const [lastCreated, setLastCreated] = React.useState<{ id: string; name: string } | null>(null);
  // Bumped only on a successful create, and used as part of each optional
  // section's `key` below. `CollapsibleSection` keeps its open/closed state in
  // local `useState(defaultOpen)`, which a later `defaultOpen` change cannot
  // affect — reset() clears field values but not that state, so without a key
  // change a section the user opened by hand (to enter a real price, say)
  // would stay open for every product created after it in the same session.
  const [createCount, setCreateCount] = React.useState(0);
  // Set when the API reports a product with this name already exists. Staff
  // re-creating an item they could not find is how stock ended up on one twin
  // while they watched the other, so the form stops and points at it.
  const [duplicateOf, setDuplicateOf] = React.useState<ExistingProduct | null>(null);

  const isSubmitting =
    createMutation.isPending || updateMutation.isPending || uploadImageMutation.isPending;
  const error = createMutation.error || updateMutation.error;

  // Form setup
  const schema = isEditing ? updateProductSchema : createProductSchema;
  const {
    register,
    handleSubmit,
    control,
    reset,
    setValue,
    setFocus,
    formState: { errors },
  } = useForm<CreateProductFormData | UpdateProductFormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      sku: '',
      description: '',
      category: '',
      brand: '',
      productModel: '',
      motorcycleModels: [],
      costPrice: 0,
      sellingPrice: 0,
      barcode: '',
      tags: [],
      specifications: {
        weight: undefined,
        weightUnit: '',
        volume: undefined,
        volumeUnit: '',
        dimensions: { length: undefined, width: undefined, height: undefined },
        dimensionsUnit: '',
        size: '',
        viscosity: '',
        color: '',
        material: '',
        warranty: '',
        origin: '',
      },
    },
  });

  // Watch prices for real-time profit margin calculation
  const costPrice = useWatch({ control, name: 'costPrice' }) ?? 0;
  const sellingPrice = useWatch({ control, name: 'sellingPrice' }) ?? 0;
  const tags = useWatch({ control, name: 'tags' }) ?? [];
  const motorcycleModels = useWatch({ control, name: 'motorcycleModels' }) ?? [];
  const specifications = useWatch({ control, name: 'specifications' });

  // Calculate profit margin in real-time
  const profitMargin = useMemo(() => {
    return calculateProfitMargin(costPrice, sellingPrice);
  }, [costPrice, sellingPrice]);

  // Badge count for the collapsed Specifications section — every filled
  // scalar plus every filled dimension, so the badge still reflects a value
  // buried inside the nested `dimensions` object.
  const filledSpecCount = useMemo(() => {
    if (!specifications) return 0;
    const { dimensions, ...rest } = specifications;
    // Units are not counted: a unit on its own is not a filled specification.
    const scalars = Object.entries(rest).filter(
      ([key, v]) => !key.endsWith('Unit') && v !== undefined && v !== '' && v !== null
    ).length;
    const dims = Object.values(dimensions ?? {}).filter((v) => v !== undefined && v !== null).length;
    return scalars + dims;
  }, [specifications]);

  // Labels for motorcycles this product is already tagged with but that are no
  // longer active, so their chips read as names rather than raw ids. Without
  // this, deactivating a motorcycle turns every product still carrying it into
  // a row of "Unknown motorcycle".
  const motorcycleModelFallbackLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const entry of product?.motorcycleModels ?? []) {
      if (isPopulatedMotorcycleModel(entry)) {
        labels[entry._id] = motorcycleModelLabel(entry);
      }
    }
    return labels;
  }, [product]);

  // "Create the product" on a kind of part passes what is already known.
  useEffect(() => {
    if (isEditing) return;
    const known = new URLSearchParams(window.location.search);
    const name = known.get('name');
    if (name) setValue('name', name);
    if (known.has('tag')) setValue('tags', known.getAll('tag'));
  }, [isEditing, setValue]);

  // Populate form when editing
  useEffect(() => {
    if (isEditing && product) {
      const categoryId = typeof product.category === 'object' 
        ? product.category._id 
        : product.category;
      
      reset({
        name: product.name,
        sku: product.sku,
        description: product.description ?? '',
        category: categoryId,
        brand: product.brand ?? '',
        productModel: product.productModel ?? '',
        motorcycleModels: (product.motorcycleModels ?? []).map(motorcycleModelId),
        costPrice: product.costPrice,
        sellingPrice: product.sellingPrice,
        barcode: product.barcode ?? '',
        tags: product.tags ?? [],
        specifications: {
          weight: product.specifications?.weight,
          weightUnit: product.specifications?.weightUnit ?? '',
          volume: product.specifications?.volume,
          volumeUnit: product.specifications?.volumeUnit ?? '',
          dimensionsUnit: product.specifications?.dimensionsUnit ?? '',
          size: product.specifications?.size ?? '',
          viscosity: product.specifications?.viscosity ?? '',
          dimensions: product.specifications?.dimensions ?? { length: undefined, width: undefined, height: undefined },
          color: product.specifications?.color ?? '',
          material: product.specifications?.material ?? '',
          warranty: product.specifications?.warranty ?? '',
          origin: product.specifications?.origin ?? '',
        },
      });
    }
  }, [isEditing, product, reset]);

  // Saves the form; `allowDuplicateName` is true only from the "Create anyway"
  // button shown after the API reported a product with the same name.
  const saveProduct = async (
    data: CreateProductFormData | UpdateProductFormData,
    allowDuplicateName: boolean
  ) => {
    try {
      // Clean up empty optional fields
      const cleanData = {
        ...data,
        sku: data.sku || undefined,
        description: data.description || undefined,
        brand: data.brand || undefined,
        productModel: data.productModel || undefined,
        // Sent even when empty, unlike the other optional fields: [] is a
        // meaningful value here ("fits nothing in particular"), and dropping
        // it would make a cleared fitment list impossible to save.
        motorcycleModels: data.motorcycleModels ?? [],
        barcode: data.barcode || undefined,
        tags: data.tags && data.tags.length > 0 ? data.tags : undefined,
        specifications: data.specifications ? {
          ...data.specifications,
          color: data.specifications.color || undefined,
          material: data.specifications.material || undefined,
          warranty: data.specifications.warranty || undefined,
          origin: data.specifications.origin || undefined,
          weightUnit: data.specifications.weightUnit || undefined,
          volumeUnit: data.specifications.volumeUnit || undefined,
          dimensionsUnit: data.specifications.dimensionsUnit || undefined,
          size: data.specifications.size || undefined,
          viscosity: data.specifications.viscosity || undefined,
        } : undefined,
      };

      let targetId: string;
      if (isEditing && productId) {
        await updateMutation.mutateAsync({
          id: productId,
          payload: cleanData as UpdateProductFormData,
        });
        targetId = productId;
      } else {
        const newProduct = await createMutation.mutateAsync({
          ...(cleanData as CreateProductFormData),
          ...(allowDuplicateName && { allowDuplicateName: true }),
        });
        targetId = newProduct._id;
        setDuplicateOf(null);
      }

      // Photos can only be uploaded once the product has an id, so this runs
      // after the save rather than as part of it. A failure leaves a perfectly
      // good product behind — say so and stay put rather than navigating away
      // and losing the message.
      const uploaded = await uploadPendingImages(targetId);
      // A failed upload leaves a perfectly good product behind. Keep the
      // message on screen, keep the form as it is, and show no success banner.
      if (!uploaded) return;

      if (isEditing) {
        router.push(`/products/${targetId}`);
        return;
      }

      const createdName = cleanData.name ?? 'product';
      reset();
      setPendingImages([]);
      setImageError(null);
      setLastCreated({ id: targetId, name: createdName });
      setCreateCount((n) => n + 1);
      show(`Created "${createdName}"`, {
        action: { label: 'View', href: `/products/${targetId}` },
      });
      setFocus('name');
    } catch (cause) {
      // Other errors are shown from the mutation state.
      setDuplicateOf(duplicateFrom(cause));
    }
  };

  const onSubmit = (data: CreateProductFormData | UpdateProductFormData) => saveProduct(data, false);

  /**
   * Uploads staged photos one at a time. Sequential, not parallel: the server
   * resizes each image with sharp, and a burst of concurrent uploads from a
   * phone camera is a memory spike on the box for no gain in wall-clock time.
   */
  const uploadPendingImages = async (targetId: string): Promise<boolean> => {
    if (pendingImages.length === 0) return true;

    setImageError(null);
    const alreadyHasImages = (product?.images?.length ?? 0) > 0;

    for (const [index, file] of pendingImages.entries()) {
      try {
        await uploadImageMutation.mutateAsync({
          productId: targetId,
          file,
          isPrimary: !alreadyHasImages && index === 0,
        });
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : 'the upload failed';
        setImageError(
          `The product was saved, but "${file.name}" could not be uploaded (${reason}). ` +
            'Remaining photos were not uploaded — retry below, or add them from the product page.'
        );
        // Drop the ones that already landed so a retry does not duplicate them.
        setPendingImages(pendingImages.slice(index));
        return false;
      }
    }

    setPendingImages([]);
    return true;
  };

  // Tag management
  const [tagInput, setTagInput] = React.useState('');

  const handleAddTag = () => {
    const trimmed = tagInput.trim().toLowerCase();
    if (trimmed && !tags.includes(trimmed) && tags.length < 20) {
      setValue('tags', [...tags, trimmed]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    setValue('tags', tags.filter(t => t !== tag));
  };

  const handleTagKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddTag();
    }
  };

  // Auth check
  if (!user || !isAdmin()) {
    return (
      <div className="container mx-auto sm:px-4 sm:py-6">
        <Alert variant="error">
          You do not have permission to {isEditing ? 'edit' : 'create'} products.
        </Alert>
        <div className="mt-4">
          <Link href="/products">
            <Button variant="secondary">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Products
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  // Loading state for edit
  if (isEditing && productLoading) {
    return (
      <div className="flex items-center justify-center min-h-100">
        <Spinner size="lg" />
      </div>
    );
  }

  // Error state for edit
  if (isEditing && productError) {
    return (
      <div className="container mx-auto sm:px-4 sm:py-6">
        <Alert variant="error" title="Error loading product">
          {productError.message}
        </Alert>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => router.back()}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            Go Back
          </Button>
        </div>
      </div>
    );
  }

  // Not found for edit
  if (isEditing && !product) {
    return (
      <div className="container mx-auto sm:px-4 sm:py-6">
        <Alert variant="warning" title="Product not found">
          The product you&apos;re trying to edit does not exist.
        </Alert>
        <div className="mt-4">
          <Link href="/products">
            <Button variant="secondary">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Products
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto sm:px-4 sm:py-6 max-w-4xl">
      {/* Header */}
      <div className="flex items-center gap-4 mb-6">
        <Link tabIndex={-1} aria-label="Back to products" href={isEditing && productId ? `/products/${productId}` : '/products'}>
          <Button aria-label="Back to products" variant="ghost" size="sm">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {isEditing ? 'Edit Product' : 'Add New Product'}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {isEditing ? 'Update product information' : 'Fill in the details for the new product'}
          </p>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
        {/* Created banner — the only handle the user has on the record just
            made, since a create no longer navigates to the detail page. */}
        {lastCreated && (
          <div className="flex items-center gap-3 rounded-lg border-2 border-yellow-400 bg-white dark:bg-gray-900 px-4 py-3">
            <p className="flex-1 text-sm font-medium text-black dark:text-gray-100">
              Created &ldquo;{lastCreated.name}&rdquo;
            </p>
            {/* `shrink-0` on both, matching the near-identical toast row: at
                375px a long product name would otherwise wrap the link and
                squeeze the dismiss button. */}
            <Link
              href={`/products/${lastCreated.id}`}
              className="shrink-0 text-sm font-semibold text-black dark:text-gray-100 underline"
            >
              View product
            </Link>
            <button
              type="button"
              onClick={() => setLastCreated(null)}
              aria-label="Dismiss"
              className="shrink-0 text-gray-400 hover:text-black dark:hover:text-gray-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {duplicateOf && (
          <Alert variant="warning" title="This product already exists">
            <p>
              {duplicateOf.sku} &ldquo;{duplicateOf.name}&rdquo; has the same name. Add stock or
              a photo to it instead, unless this really is a different item.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Link
                href={`/products/${duplicateOf.productId}`}
                className="text-sm font-semibold text-black dark:text-gray-100 underline"
              >
                Open {duplicateOf.sku}
              </Link>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setDuplicateOf(null);
                  void handleSubmit((data) => saveProduct(data, true))();
                }}
                className="text-sm font-semibold text-black dark:text-gray-100 underline disabled:opacity-50"
              >
                Create anyway
              </button>
            </div>
          </Alert>
        )}

        {/* Error Alert */}
        {error && !duplicateOf && (
          <Alert variant="error">
            {apiErrorMessage(error)}
          </Alert>
        )}

        {/* The product saved but a photo did not — a partial success, not a
            failure, so it is worded so the user does not re-create the product. */}
        {imageError && (
          <Alert variant="warning" title="Product saved, photo upload failed">
            {imageError}
          </Alert>
        )}

        {/* Basic Information */}
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
            Basic Information
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Product Name *"
                placeholder="e.g., Cordless Power Drill 20V"
                error={errors.name?.message}
                {...register('name')}
              />
            </div>

            <Input
              label="SKU (Optional)"
              placeholder="Auto-generated if empty"
              error={errors.sku?.message}
              {...register('sku')}
            />

            <div>
              <label htmlFor="products-new-category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Category *
              </label>
              <Controller
                name="category"
                control={control}
                render={({ field }) => (
                  <Combobox
                    options={categoryOptions}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    isLoading={categoriesLoading}
                    placeholder="Search categories..."
                    error={errors.category?.message}
                  />
                )}
              />
            </div>

            <Input id="products-new-category"
              label="Brand (Optional)"
              placeholder="e.g., DeWalt"
              error={errors.brand?.message}
              {...register('brand')}
            />

            <Input
              label="Product Model (Optional)"
              placeholder="e.g., 45120-KVB-901"
              error={errors.productModel?.message}
              {...register('productModel')}
            />

            <div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Barcode (Optional)"
                    placeholder="e.g., 123456789012"
                    error={errors.barcode?.message}
                    {...register('barcode')}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setScannerOpen((open) => !open)}
                  disabled={isSubmitting}
                  className="mb-px inline-flex items-center gap-2 px-3 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-md text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  aria-expanded={scannerOpen}
                >
                  <ScanLine className="w-4 h-4" />
                  {scannerOpen ? 'Close' : 'Scan'}
                </button>
              </div>

              {scannerOpen && (
                <div className="mt-3">
                  <BarcodeScanner
                    onScan={(value) => {
                      // One product has one barcode, so a read replaces the
                      // field and closes the scanner rather than staying open
                      // and overwriting on the next stray read.
                      setValue('barcode', value, { shouldValidate: true, shouldDirty: true });
                      setScannerOpen(false);
                    }}
                    onClose={() => setScannerOpen(false)}
                    hint="Hold the product barcode inside the frame. The code fills the field and the scanner closes."
                  />
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <label htmlFor="products-new-description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Description (Optional)
              </label>
              <textarea id="products-new-description"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-transparent resize-none"
                rows={4}
                placeholder="Detailed product description..."
                {...register('description')}
              />
              {errors.description?.message && (
                <p className="mt-1 text-sm text-red-600">{errors.description.message}</p>
              )}
            </div>

            <div className="md:col-span-2">
              <MotorcycleModelPicker
                value={motorcycleModels}
                onChange={(ids) =>
                  setValue('motorcycleModels', ids, { shouldDirty: true })
                }
                disabled={isSubmitting}
                label="Fits Motorcycles (Optional)"
                helperText="Add every motorcycle this part fits. Staff can then filter products and search sales by motorcycle."
                error={errors.motorcycleModels?.message}
                fallbackLabels={motorcycleModelFallbackLabels}
              />
            </div>

            <div className="md:col-span-2">
              <ProductImagePicker
                files={pendingImages}
                onChange={setPendingImages}
                existingCount={product?.images?.length ?? 0}
                disabled={isSubmitting}
              />
            </div>
          </div>
        </div>

        {/* Pricing */}
        <CollapsibleSection
          key={`pricing-${createCount}`}
          title="Pricing"
          defaultOpen={false}
          error={!!errors.costPrice || !!errors.sellingPrice}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Controller
              name="costPrice"
              control={control}
              render={({ field }) => (
                <Input
                  type="number"
                  label="Cost Price (₱) *"
                  placeholder="0.00"
                  step="0.01"
                  min="0"
                  error={errors.costPrice?.message}
                  value={field.value ?? ''}
                  onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : 0)}
                />
              )}
            />

            <Controller
              name="sellingPrice"
              control={control}
              render={({ field }) => (
                <Input
                  type="number"
                  label="Selling Price (₱) *"
                  placeholder="0.00"
                  step="0.01"
                  min="0"
                  error={errors.sellingPrice?.message}
                  value={field.value ?? ''}
                  onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : 0)}
                />
              )}
            />

            {/* Real-time Profit Margin Display */}
            <div className="flex flex-col">
              <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Profit Margin
              </p>
              <div className={`
                flex items-center gap-2 px-3 py-2 rounded-md border
                ${profitMargin >= 20
                  ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
                  : profitMargin >= 10
                    ? 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800'
                    : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
                }
              `}>
                <TrendingUp className={`
                  w-5 h-5
                  ${profitMargin >= 20
                    ? 'text-green-600 dark:text-green-400'
                    : profitMargin >= 10
                      ? 'text-yellow-600 dark:text-yellow-400'
                      : 'text-red-600 dark:text-red-400'
                  }
                `} />
                <span className={`
                  text-lg font-bold
                  ${profitMargin >= 20
                    ? 'text-green-700 dark:text-green-300'
                    : profitMargin >= 10
                      ? 'text-yellow-700 dark:text-yellow-300'
                      : 'text-red-700 dark:text-red-300'
                  }
                `}>
                  {profitMargin.toFixed(1)}%
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {profitMargin >= 20
                  ? 'Good profit margin'
                  : profitMargin >= 10
                    ? 'Moderate profit margin'
                    : profitMargin > 0
                      ? 'Low profit margin'
                      : 'No profit or loss'}
              </p>
            </div>
          </div>
        </CollapsibleSection>

        {/* Tags */}
        <CollapsibleSection
          key={`tags-${createCount}`}
          title="Tags"
          defaultOpen={false}
          badge={tags.length}
          error={!!errors.tags}
        >
          <div className="space-y-3">
            {/* Tag input */}
            <div className="flex gap-2">
              <Input
                aria-label="Add a tag"
                placeholder="Add a tag..."
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
                className="flex-1"
              />
              <Button aria-label="Add tag" type="button" variant="secondary" onClick={handleAddTag}>
                <Plus className="w-4 h-4" />
              </Button>
            </div>

            {/* Tags list */}
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded text-sm"
                  >
                    {tag}
                    <button aria-label="Remove tag"
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="-my-1 -mr-2 p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tags.length}/20 tags
            </p>
          </div>
        </CollapsibleSection>

        {/* Specifications */}
        <CollapsibleSection
          key={`specifications-${createCount}`}
          title="Specifications"
          defaultOpen={false}
          badge={filledSpecCount}
          error={!!errors.specifications}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Controller
                  name="specifications.weight"
                  control={control}
                  render={({ field }) => (
                    <Input
                      type="number"
                      label="Weight"
                      placeholder="0.0"
                      step="0.01"
                      min="0"
                      value={field.value ?? ''}
                      onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)}
                    />
                  )}
                />
              </div>
              <SpecUnitSelect
                label="Weight unit"
                units={SPEC_UNITS.weight.slice(1)}
                emptyLabel={SPEC_UNITS.weight[0]}
                registration={register('specifications.weightUnit')}
              />
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Controller
                  name="specifications.volume"
                  control={control}
                  render={({ field }) => (
                    <Input
                      type="number"
                      label="Volume"
                      placeholder="e.g., 800"
                      step="0.01"
                      min="0"
                      value={field.value ?? ''}
                      onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)}
                    />
                  )}
                />
              </div>
              <SpecUnitSelect
                label="Volume unit"
                units={SPEC_UNITS.volume}
                emptyLabel="Unit"
                registration={register('specifications.volumeUnit')}
                error={errors.specifications?.volumeUnit?.message}
              />
            </div>

            <Input
              label="Size"
              placeholder="e.g., 110/70-17, 6200, 14T"
              {...register('specifications.size')}
            />

            <Input
              label="Viscosity"
              placeholder="e.g., 10W-40"
              {...register('specifications.viscosity')}
            />

            <Input
              label="Color"
              placeholder="e.g., Black"
              {...register('specifications.color')}
            />

            <Input
              label="Material"
              placeholder="e.g., Steel"
              {...register('specifications.material')}
            />

            <Input
              label="Warranty"
              placeholder="e.g., 1 year"
              {...register('specifications.warranty')}
            />

            <Input
              label="Origin"
              placeholder="e.g., Japan"
              {...register('specifications.origin')}
            />
          </div>

          {/* Dimensions */}
          <div className="mt-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Dimensions</span>
              <SpecUnitSelect
                label="Dimensions unit"
                units={SPEC_UNITS.dimensions.slice(1)}
                emptyLabel={SPEC_UNITS.dimensions[0]}
                registration={register('specifications.dimensionsUnit')}
              />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <Controller
                name="specifications.dimensions.length"
                control={control}
                render={({ field }) => (
                  <Input
                    type="number"
                    placeholder="Length"
                    step="0.1"
                    min="0"
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)}
                  />
                )}
              />
              <Controller
                name="specifications.dimensions.width"
                control={control}
                render={({ field }) => (
                  <Input
                    type="number"
                    placeholder="Width"
                    step="0.1"
                    min="0"
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)}
                  />
                )}
              />
              <Controller
                name="specifications.dimensions.height"
                control={control}
                render={({ field }) => (
                  <Input
                    type="number"
                    placeholder="Height"
                    step="0.1"
                    min="0"
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : undefined)}
                  />
                )}
              />
            </div>
          </div>
        </CollapsibleSection>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
          <Link href={isEditing && productId ? `/products/${productId}` : '/products'}>
            <Button type="button" variant="secondary" disabled={isSubmitting}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? (
              <span className="flex items-center gap-2">
                <Spinner size="sm" />
                {isEditing ? 'Saving...' : 'Creating...'}
              </span>
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" />
                {isEditing ? 'Save Changes' : 'Create Product'}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

// Page components
export default function NewProductPage() {
  return <ProductForm mode="create" />;
}
