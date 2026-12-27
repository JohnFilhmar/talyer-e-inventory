import React from 'react';
import Image from 'next/image';
import { resolveImageUrl } from '@/lib/images/resolveImageUrl';

interface PartPhotoProps {
  url: string;
  alt: string;
  /** Sizes it: the photo fills this box. */
  className?: string;
  /** Shows the whole photo instead of filling the box. For judging a part. */
  whole?: boolean;
}

/** A photo of a part that is not in the catalogue. */
export const PartPhoto: React.FC<PartPhotoProps> = ({ url, alt, className = 'h-20 w-20', whole = false }) => (
  <span className={`relative block shrink-0 overflow-hidden rounded-md bg-gray-100 dark:bg-gray-800 ${className}`}>
    <Image src={resolveImageUrl(url)} alt={alt} fill sizes="(max-width: 640px) 100vw, 512px" className={whole ? 'object-contain' : 'object-cover'} />
  </span>
);

export default PartPhoto;
