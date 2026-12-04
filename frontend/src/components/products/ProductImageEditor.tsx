'use client';

import React, { useState, useCallback, useRef } from 'react';
import Image from 'next/image';
import {
  Star,
  Trash2,
  GripVertical,
  AlertCircle,
  ImagePlus,
  Loader2,
  Camera,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { useUploadProductImage, useDeleteProductImage, useSetProductImageAsPrimary, useUpdateProduct } from '@/hooks/useProducts';
import type { ProductImage } from '@/types/product';
import { resolveImageUrl } from '@/lib/images/resolveImageUrl';

/** Matches multer's limit on the server, so the form cannot accept what the API refuses. */
const MAX_FILE_SIZE = 5 * 1024 * 1024;

interface ProductImageEditorProps {
  productId: string;
  images: ProductImage[];
  onImagesChange?: () => void;
}

/**
 * ProductImageEditor component
 * 
 * Allows editing product images:
 * - Upload new images
 * - Delete images
 * - Set primary image
 * - Drag to reorder
 */
export const ProductImageEditor: React.FC<ProductImageEditorProps> = ({
  productId,
  images,
  onImagesChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  // A separate input, because `capture` cannot be toggled per click — the
  // attribute is read when the picker opens, so the two entry points need
  // two inputs. On desktop `capture` is ignored and this behaves as a normal
  // file picker, so the button is harmless there rather than broken.
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [localImages, setLocalImages] = useState<ProductImage[]>(images);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Sync local images with props. This is adjusted during render rather than
  // in an effect: an effect commits the stale list and paints it before the
  // correction lands, and the React Compiler lint rejects a synchronous
  // setState in an effect body.
  const [syncedImages, setSyncedImages] = useState(images);
  if (images !== syncedImages) {
    setSyncedImages(images);
    setLocalImages(images);
  }

  // Mutations
  const uploadMutation = useUploadProductImage();
  const deleteMutation = useDeleteProductImage();
  const setPrimaryMutation = useSetProductImageAsPrimary();
  const updateMutation = useUpdateProduct();

  const isLoading = uploadMutation.isPending || deleteMutation.isPending || setPrimaryMutation.isPending || updateMutation.isPending;

  // Handle file selection
  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadError(null);

    // Upload each file
    for (const file of Array.from(files)) {
      // Validate file type
      if (!file.type.startsWith('image/')) {
        setUploadError(`${file.name} is not an image file`);
        continue;
      }

      // 5MB, matching multer's limit on the server. This said 10MB, so a 6MB
      // file passed here and was then rejected by the API — while the help text
      // below actively told the user 10MB was allowed.
      if (file.size > MAX_FILE_SIZE) {
        setUploadError(`${file.name} is too large. Max size is 5MB`);
        continue;
      }

      try {
        // First image becomes primary if no images exist
        const isPrimary = localImages.length === 0;
        await uploadMutation.mutateAsync({ productId, file, isPrimary });
        onImagesChange?.();
      } catch (error) {
        setUploadError(error instanceof Error ? error.message : 'Failed to upload image');
      }
    }

    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (cameraInputRef.current) {
      cameraInputRef.current.value = '';
    }
  }, [productId, localImages.length, uploadMutation, onImagesChange]);

  // Handle delete
  const handleDelete = useCallback(async (imageId: string) => {
    if (!confirm('Are you sure you want to delete this image?')) return;

    try {
      await deleteMutation.mutateAsync({ productId, imageId });
      onImagesChange?.();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Failed to delete image');
    }
  }, [productId, deleteMutation, onImagesChange]);

  // Handle set as primary
  const handleSetPrimary = useCallback(async (imageId: string) => {
    try {
      await setPrimaryMutation.mutateAsync({ productId, imageId, currentImages: images });
      onImagesChange?.();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Failed to set primary image');
    }
  }, [productId, images, setPrimaryMutation, onImagesChange]);

  // Drag and drop handlers (for reordering)
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedIndex === null || draggedIndex === index) return;
    setDragOverIndex(index);
  };

  const handleDragLeave = () => {
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDrop = async (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    // Reorder images locally first for instant feedback
    const reorderedImages = [...localImages];
    const [draggedImage] = reorderedImages.splice(draggedIndex, 1);
    reorderedImages.splice(dropIndex, 0, draggedImage);
    setLocalImages(reorderedImages);

    setDraggedIndex(null);
    setDragOverIndex(null);

    // Persist the new order to the backend
    try {
      const updatedImages = reorderedImages.map((img) => ({
        url: img.url,
        isPrimary: img.isPrimary,
      }));

      await updateMutation.mutateAsync({
        id: productId,
        payload: { images: updatedImages },
      });
      onImagesChange?.();
    } catch (error) {
      // Revert on error
      setLocalImages(images);
      setUploadError(error instanceof Error ? error.message : 'Failed to reorder images');
    }
  };

  return (
    <div className="space-y-4">
      {/* Error Alert */}
      {uploadError && (
        <Alert variant="error">
          <div className="flex items-center justify-between">
            <span>{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="ml-4 text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300"
            >
              ✕
            </button>
          </div>
        </Alert>
      )}

      {/* The file inputs live outside every clickable element. `input.click()`
          dispatches a click on the input that bubbles like any other, so an input
          nested in the drop zone sent "Take photo" on to the zone's own handler,
          which opened the gallery picker in the same tap: phones showed the
          gallery, or both pickers, instead of the camera. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={handleFileSelect}
        className="hidden"
        disabled={isLoading}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelect}
        className="hidden"
        disabled={isLoading}
      />

      {/* Upload Area */}
      <div
        className={`
          relative border-2 border-dashed rounded-lg p-6 text-center transition-colors
          ${isLoading
            ? 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800/50'
            : 'border-gray-300 dark:border-gray-600 hover:border-yellow-400 dark:hover:border-yellow-500 cursor-pointer'
          }
        `}
        onClick={() => !isLoading && fileInputRef.current?.click()}
      >
        {uploadMutation.isPending ? (
          <div className="flex flex-col items-center gap-2 text-gray-500 dark:text-gray-400">
            <Loader2 className="w-8 h-8 animate-spin text-yellow-500" />
            <span className="text-sm">Uploading...</span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-gray-500 dark:text-gray-400">
            <ImagePlus className="w-8 h-8" />
            <span className="text-sm font-medium">Click to upload images</span>
            <span className="text-xs">JPEG, PNG, or WebP (max 5MB each)</span>
          </div>
        )}
      </div>

      {/* Shooting a photo straight into the product is the common case on a
          phone at the counter; a stock photo rarely matches the box on the
          shelf. Beside the drop zone, not inside it, so no tap reaches two
          handlers. */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-md text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <ImagePlus className="w-4 h-4" />
          Choose photos
        </button>
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-md text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Camera className="w-4 h-4" />
          Take photo
        </button>
      </div>

      {/* Images Grid */}
      {localImages.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {localImages.map((image, index) => (
            <div
              key={image._id}
              draggable={!isLoading}
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragLeave={handleDragLeave}
              onDragEnd={handleDragEnd}
              onDrop={(e) => handleDrop(e, index)}
              className={`
                relative group rounded-lg overflow-hidden border-2 transition-all cursor-grab active:cursor-grabbing
                ${image.isPrimary
                  ? 'border-yellow-500 ring-2 ring-yellow-500/20'
                  : 'border-gray-200 dark:border-gray-700'
                }
                ${draggedIndex === index ? 'opacity-50 scale-95' : ''}
                ${dragOverIndex === index && draggedIndex !== index ? 'border-yellow-400 border-dashed scale-105' : ''}
              `}
            >
              {/* Image */}
              <div className="relative aspect-square bg-gray-100 dark:bg-gray-800">
                <Image
                  src={resolveImageUrl(image.url)}
                  alt={`Product image ${index + 1}`}
                  fill
                  className="object-cover pointer-events-none"
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                />

                {/* Primary Badge */}
                {image.isPrimary && (
                  <div className="absolute top-2 left-2 px-2 py-1 bg-yellow-500 text-white text-xs font-medium rounded">
                    Primary
                  </div>
                )}

                {/* Drag Handle */}
                <div className="absolute top-2 right-2 p-1 bg-black/50 rounded opacity-0 group-hover:opacity-100 transition-opacity">
                  <GripVertical className="w-4 h-4 text-white" />
                </div>

                {/* Actions Overlay */}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  {!image.isPrimary && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSetPrimary(image._id);
                      }}
                      disabled={isLoading}
                      title="Set as primary"
                    >
                      <Star className="w-4 h-4" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(image._id);
                    }}
                    disabled={isLoading}
                    title="Delete image"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {/* Image Index */}
              <div className="absolute bottom-2 left-2 px-2 py-0.5 bg-black/50 text-white text-xs rounded">
                {index + 1}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {localImages.length === 0 && !uploadMutation.isPending && (
        <div className="text-center py-8 text-gray-500 dark:text-gray-400">
          <AlertCircle className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p className="text-sm">No images uploaded yet</p>
          <p className="text-xs mt-1">Upload images to showcase your product</p>
        </div>
      )}

      {/* Image Count */}
      {localImages.length > 0 && (
        <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
          {localImages.length} image{localImages.length !== 1 ? 's' : ''} • Drag to reorder • First primary image is used as thumbnail
        </p>
      )}
    </div>
  );
};

export default ProductImageEditor;
