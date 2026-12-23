'use client';

import React, { useEffect, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Save, TrendingUp, X, Plus, ImageIcon, ScanLine } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useProduct, useUpdateProduct } from '@/hooks/useProducts';
import { useActiveCategories } from '@/hooks/useCategories';
import { Input } from '@/components/ui/Input';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { SpecUnitSelect } from '@/components/products/SpecUnitSelect';
import { Combobox, type ComboboxOption } from '@/components/ui/Combobox';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { Spinner } from '@/components/ui/Spinner';
import { CollapsibleSection } from '@/components/ui';
import { ProductImageEditor } from '@/components/products';
import { MotorcycleModelPicker } from '@/components/motorcycle-models';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import { updateProductSchema, type UpdateProductFormData, SPEC_UNITS } from '@/utils/validators/product';
import { calculateProfitMargin } from '@/types/product';
import {
  isPopulatedMotorcycleModel,
  motorcycleModelId,
  motorcycleModelLabel,
} from '@/types/motorcycleModel';

/**
 * Edit Product Page
 * 
 * Dedicated page for editing existing products
 * Features real-time profit margin calculation and image management
 */
export default function EditProductPage() {
  const params = useParams();
  const router = useRouter();
  const productId = params.id as string;
  const { user, isAdmin } = useAuth();
  // Fetch product
  const { data: product, isLoading: productLoading, error: productError } = useProduct(productId);

  // Fetch categories for dropdown
  const { data: categories, isLoading: categoriesLoading } = useActiveCategories();

  // Categories are a flat list here rather than the indented tree the old
  // select showed — the combobox filters by substring, so hierarchy is not what
  // the user navigates by any more.
  const categoryOptions = useMemo<ComboboxOption[]>(
    () => (categories ?? []).map((cat) => ({ value: cat._id, label: cat.name })),
    [categories]
  );

  // Mutation
  const updateMutation = useUpdateProduct();

  // Scanning fills the barcode field rather than the user reading digits off a
  // label and typing them. A misread digit here is baked into the catalog, so
  // every later scan of the real product misses.
  const [scannerOpen, setScannerOpen] = React.useState(false);
  const isSubmitting = updateMutation.isPending;

  // Form setup
  const {
    register,
    handleSubmit,
    control,
    reset,
    setValue,
    formState: { errors },
  } = useForm<UpdateProductFormData>({
    resolver: zodResolver(updateProductSchema),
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
      isActive: true,
      isDiscontinued: false,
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

  // Whether the loaded product already holds data in each optional section —
  // used only as `defaultOpen`, below, so an existing value is never hidden
  // behind a collapsed chevron on load.
  const hasPricing = !!product && ((product.costPrice ?? 0) > 0 || product.sellingPrice > 0);
  const hasTags = (product?.tags?.length ?? 0) > 0;
  const hasSpecs = !!product?.specifications && Object.values(product.specifications).some(
    (value) =>
      value !== undefined &&
      value !== null &&
      value !== '' &&
      !(typeof value === 'object' && Object.values(value).every((v) => v === undefined || v === null))
  );

  // Labels for motorcycles this product carries that are no longer active, so
  // their chips read as names rather than raw ids. Without this, deactivating a
  // motorcycle turns every product still carrying it into "Unknown motorcycle".
  const motorcycleModelFallbackLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const entry of product?.motorcycleModels ?? []) {
      if (isPopulatedMotorcycleModel(entry)) {
        labels[entry._id] = motorcycleModelLabel(entry);
      }
    }
    return labels;
  }, [product]);

  // Populate form when product loads
  useEffect(() => {
    if (product) {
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
        isActive: product.isActive,
        isDiscontinued: product.isDiscontinued,
      });
    }
  }, [product, reset]);

  // Handle form submission
  const onSubmit = async (data: UpdateProductFormData) => {
    try {
      // An update sends what the form holds, including the empty values.
      //
      // This used to run every optional field through `|| undefined` to "clean
      // up" blanks. That is create-form logic, and on an update it is a data
      // loss bug: JSON.stringify drops undefined keys, so a field the user
      // cleared never reached the server at all and the old value survived the
      // save. Clearing a brand, a product model, a description, the tags or any
      // specification silently did nothing — the form even showed the change
      // until it was reloaded.
      //
      // Empty is a legitimate value for every optional field here, and the
      // route validators only bound length, so '' and [] both pass.
      const cleanData = {
        ...data,
        // The one field that is NOT clearable. SKU is the product's identity,
        // it is unique, and it is auto-generated when absent — blanking it
        // would either 400 on the pattern check or collide with every other
        // blank SKU. Omitting it leaves the existing one alone.
        sku: data.sku || undefined,
        description: data.description ?? '',
        brand: data.brand ?? '',
        productModel: data.productModel ?? '',
        motorcycleModels: data.motorcycleModels ?? [],
        barcode: data.barcode ?? '',
        tags: data.tags ?? [],
        // Sent whole. Mongoose replaces the subdocument rather than merging it,
        // so a numeric field the user cleared is absent here and is cleared on
        // the server too.
        specifications: data.specifications ?? {},
      };

      await updateMutation.mutateAsync({
        id: productId,
        payload: cleanData,
      });
      router.push(`/products/${productId}`);
    } catch {
      // Error handled by mutation state
    }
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
          You do not have permission to edit products.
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

  // Loading state
  if (productLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Spinner size="lg" />
      </div>
    );
  }

  // Error state
  if (productError) {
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

  // Not found
  if (!product) {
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
        <Link tabIndex={-1} aria-label="Back to product" href={`/products/${productId}`}>
          <Button aria-label="Back to product" variant="ghost" size="sm">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            Edit Product
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {product.name}
          </p>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
        {/* Error Alert */}
        {updateMutation.error && (
          <Alert variant="error">
            {apiErrorMessage(updateMutation.error)}
          </Alert>
        )}

        {/* Status Controls */}
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
            Status
          </h2>
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 text-yellow-500 border-gray-300 rounded focus:ring-yellow-500"
                {...register('isActive')}
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">
                Active (visible in listings)
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 text-red-500 border-gray-300 rounded focus:ring-red-500"
                {...register('isDiscontinued')}
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">
                Discontinued
              </span>
            </label>
          </div>
        </div>

        {/* Product Images */}
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
          <div className="flex items-center gap-2 mb-4">
            <ImageIcon className="w-5 h-5 text-gray-500" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              Product Images
            </h2>
          </div>
          <ProductImageEditor
            productId={productId}
            images={product.images ?? []}
            onImagesChange={() => {
              // Refetch product to get updated images
              // The hook will automatically refetch due to query invalidation
            }}
          />
        </div>

        {/* Basic Information */}
        <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
            Basic Information
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Product Name"
                placeholder="e.g., Cordless Power Drill 20V"
                error={errors.name?.message}
                {...register('name')}
              />
            </div>

            <Input
              label="SKU"
              placeholder="e.g., PROD-000001"
              error={errors.sku?.message}
              {...register('sku')}
            />

            <div>
              <label htmlFor="products-id-edit-category" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Category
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

            <Input id="products-id-edit-category"
              label="Brand"
              placeholder="e.g., DeWalt"
              error={errors.brand?.message}
              {...register('brand')}
            />

            <Input
              label="Product Model"
              placeholder="e.g., 45120-KVB-901"
              error={errors.productModel?.message}
              {...register('productModel')}
            />

            <div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Barcode"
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
              <label htmlFor="products-id-edit-description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Description
              </label>
              <textarea id="products-id-edit-description"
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
                label="Fits Motorcycles"
                helperText="Add every motorcycle this part fits. Staff can then filter products and search sales by motorcycle."
                error={errors.motorcycleModels?.message}
                fallbackLabels={motorcycleModelFallbackLabels}
              />
            </div>
          </div>
        </div>

        {/* Pricing */}
        <CollapsibleSection
          key={`pricing-${productId}`}
          title="Pricing"
          defaultOpen={hasPricing}
          error={!!errors.costPrice || !!errors.sellingPrice}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Controller
              name="costPrice"
              control={control}
              render={({ field }) => (
                <Input
                  type="number"
                  label="Cost Price (₱)"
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
                  label="Selling Price (₱)"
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
          key={`tags-${productId}`}
          title="Tags"
          defaultOpen={hasTags}
          badge={tags.length}
          error={!!errors.tags}
        >
          <div className="space-y-3">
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
          key={`specifications-${productId}`}
          title="Specifications"
          defaultOpen={hasSpecs}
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
          <Link href={`/products/${productId}`}>
            <Button type="button" variant="secondary" disabled={updateMutation.isPending}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" variant="primary" disabled={updateMutation.isPending}>
            {updateMutation.isPending ? (
              <span className="flex items-center gap-2">
                <Spinner size="sm" />
                Saving...
              </span>
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" />
                Save Changes
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
