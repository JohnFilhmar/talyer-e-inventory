import React from 'react';
import { PartPhoto } from './PartPhoto';
import { motorcycleModelLabel } from '@/types/motorcycleModel';
import { formatCurrency, formatDateTime } from '@/types/service';
import {
  PART_CONDITION_LABELS, PART_MEASUREMENT_LABELS, PART_SAFETY_LABELS, PART_SHAPE_LABELS, PART_SOURCE_LABELS, type PartPiece,
} from '@/types/part';

/** The photo of a part and everything staff said about it. Blank answers are left out. */
export const PartFacts: React.FC<{ piece: PartPiece }> = ({ piece }) => {
  const sizes = Object.entries(PART_MEASUREMENT_LABELS)
    .filter(([name]) => piece.measurements?.[name as keyof typeof PART_MEASUREMENT_LABELS])
    .map(([name, label]) => `${label} ${piece.measurements?.[name as keyof typeof PART_MEASUREMENT_LABELS]} mm`);
  const facts: [string, string | undefined][] = [
    ['Looks like', PART_SHAPE_LABELS[piece.shape]],
    ['Condition', PART_CONDITION_LABELS[piece.condition]],
    ['For brakes, steering or wheels', PART_SAFETY_LABELS[piece.safety]],
    ['Sizes', sizes.join(', ')],
    ['Motorcycle', piece.motorcycleModels.map(motorcycleModelLabel).join(', ')],
    ['Tags', piece.tags.join(', ')],
    ['Came from', PART_SOURCE_LABELS[piece.source]],
    ['Searched the catalogue for', piece.catalogueSearch],
    ['Suggested price', piece.suggestedPrice === undefined ? undefined : formatCurrency(piece.suggestedPrice)],
    ['Branch', piece.branch.name],
    ['Sent by', `${piece.sentBy?.name ?? 'Unknown'}, ${formatDateTime(piece.createdAt)}`],
  ];
  return (
    <div className="space-y-4">
      <PartPhoto url={piece.photo} alt={piece.description} whole className="h-64 w-full sm:h-80" />
      <p className="text-lg font-semibold text-black wrap-anywhere dark:text-gray-100">{piece.description}</p>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        {facts.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}>
            <dt className="text-gray-600 dark:text-gray-400">{label}</dt>
            <dd className="font-medium text-black wrap-anywhere dark:text-gray-100">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

export default PartFacts;
