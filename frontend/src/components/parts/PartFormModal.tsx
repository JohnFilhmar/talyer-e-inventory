'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Camera, ImagePlus } from 'lucide-react';
import { ChoiceButtons } from './ChoiceButtons';
import { KindPicker, NONE } from './KindPicker';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { CollapsibleSection } from '@/components/ui/CollapsibleSection';
import { Combobox } from '@/components/ui/Combobox';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/hooks/useAuth';
import { groupByMake, useActiveMotorcycleModels } from '@/hooks/useMotorcycleModels';
import { useCreatePart, usePartMatches } from '@/hooks/useParts';
import { useProductSearch } from '@/hooks/useProducts';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { maxUploadBytes, maxUploadLabel } from '@/lib/imageDownscale';
import { amountOf, listOf, measurementsOf } from '@/lib/parts/partInput';
import { motorcycleModelLabel } from '@/types/motorcycleModel';
import {
  PART_CONDITION_LABELS, PART_MEASUREMENT_LABELS, PART_SAFETY_LABELS, PART_SHAPE_LABELS, PART_SOURCE_LABELS,
  type PartCondition, type PartPiece, type PartSafety, type PartShape, type PartSource,
} from '@/types/part';

interface PartFormModalProps {
  /** The branch the part is at. */
  branchId: string;
  onClose: () => void;
}

const PhotoField: React.FC<{ photo: File | null; onChange: (photo: File) => void }> = ({ photo, onChange }) => {
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const [file] = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!file) return;
    if (file.size > maxUploadBytes(file)) {
      setError(`That photo is larger than ${maxUploadLabel(file)}.`);
      return;
    }
    setError(null);
    onChange(file);
  };
  const buttonClass =
    'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-4 text-sm font-medium focus-within:ring-2 focus-within:ring-yellow-400';

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">Photo of the part</p>
      {preview && (
        // next/image cannot take a blob: URL.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="The part" className="mb-2 max-h-64 w-full rounded-md bg-gray-100 object-contain dark:bg-gray-800" />
      )}
      <div className="flex flex-wrap gap-2">
        <label className={`${buttonClass} bg-black text-white hover:bg-gray-800`}>
          <Camera className="h-4 w-4" />
          {photo ? 'Take it again' : 'Take photo'}
          <input type="file" accept="image/*" capture="environment" onChange={pick} className="sr-only" />
        </label>
        <label className={`${buttonClass} border-2 border-black text-black hover:bg-gray-100 dark:border-gray-400 dark:text-gray-100 dark:hover:bg-gray-800`}>
          <ImagePlus className="h-4 w-4" />
          Choose photo
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} className="sr-only" />
        </label>
      </div>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
};

const SentMessage: React.FC<{ piece: PartPiece; onClose: () => void }> = ({ piece, onClose }) => (
  <div className="space-y-4 p-4 text-center sm:p-6" role="status">
    <p className="text-sm text-gray-600 dark:text-gray-400">Write this on tape and stick it on the part:</p>
    <p className="text-4xl font-bold text-black dark:text-gray-100">{piece.number}</p>
    <p className="text-gray-900 dark:text-gray-100">
      {{
        waiting: 'Sent to an admin for a price. There is no phone alert, so message them if a customer is waiting. You can add it to the sale once it is approved.',
        not_for_sale: 'Saved, but it cannot be sold: it is for brakes, steering or wheels and nobody knows exactly what it is.',
      }[piece.state as string] ?? 'It is for sale now.'}
    </p>
    <Button fullWidth onClick={onClose}>Done</Button>
  </div>
);

/** Describe a part nobody can find in the catalogue, and send it to an admin for a price. */
export const PartFormModal: React.FC<PartFormModalProps> = ({ branchId, onClose }) => {
  const { isAdmin } = useAuth();
  const [requestId] = useState(() => crypto.randomUUID());
  const [search, setSearch] = useState('');
  const [notListed, setNotListed] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [shape, setShape] = useState<PartShape | null>(null);
  const [safety, setSafety] = useState<PartSafety | null>(null);
  const [condition, setCondition] = useState<PartCondition | null>(null);
  const [source, setSource] = useState<PartSource>('unknown');
  const [measured, setMeasured] = useState<Record<string, string>>({});
  const [bikeId, setBikeId] = useState('');
  const [tagText, setTagText] = useState('');
  const [chosenKind, setChosenKind] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');

  const { data: found = [] } = useProductSearch(notListed ? '' : search, 5);
  const { data: bikes } = useActiveMotorcycleModels();
  const bikeOptions = useMemo(
    () => groupByMake(bikes ?? []).flatMap(({ make, models }) =>
      models.map((model) => ({ value: model._id, label: motorcycleModelLabel(model), group: make }))),
    [bikes]
  );
  const details = { tags: listOf(tagText), motorcycleModels: bikeId ? [bikeId] : [], measurements: measurementsOf(measured) };
  const matches = usePartMatches(shape ? { shape, text: search.trim(), ...details } : null);
  const kinds = matches.data ?? [];
  const kind = kinds.find(({ _id }) => _id === chosenKind);
  const create = useCreatePart();

  // Named one by one, so the button never just sits there grey.
  const missing = [
    !photo && 'a photo', !shape && 'what it looks like', !safety && 'the safety question', !condition && 'its condition',
    !chosenKind && 'the match', !description.trim() && 'a description',
  ].filter((entry): entry is string => Boolean(entry));

  const pickKind = (value: string) => {
    setChosenKind(value);
    const picked = kinds.find(({ _id }) => _id === value);
    if (picked && !description.trim()) setDescription(picked.name);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    // The sale form is an ancestor in React even though this is drawn elsewhere.
    event.stopPropagation();
    if (!photo || !shape || !safety || !condition || missing.length > 0) return;
    create.mutate({
      photo,
      payload: {
        clientRequestId: requestId, branch: branchId, catalogueSearch: search.trim(), shape, safety, condition, source, ...details,
        description: description.trim(), staffKind: chosenKind === NONE ? undefined : chosenKind ?? undefined,
        shownKinds: kinds.map(({ _id }) => _id),
        ...(isAdmin() ? { price: amountOf(price), costPrice: amountOf(cost) } : { suggestedPrice: amountOf(price) }),
      },
    });
  };

  return (
    <Modal isOpen onClose={onClose} title="Part not in list" size="lg" showCloseButton closeOnOverlay={false}>
      {create.data ? <SentMessage piece={create.data} onClose={onClose} /> : (
        <form onSubmit={submit} className="space-y-6 p-4 sm:p-6">
          <div className="space-y-2">
            <Input
              label="Search the catalogue first" value={search} disabled={notListed} autoFocus fullWidth maxLength={100}
              placeholder="e.g. clutch spring" onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
            />
            {!notListed && found.length > 0 && (
              <div className="rounded-md border border-gray-200 p-3 text-sm dark:border-gray-700">
                <p className="mb-1 font-medium text-gray-900 dark:text-gray-100">Is it one of these? Close this and add it to the sale instead.</p>
                <ul className="list-inside list-disc text-gray-700 dark:text-gray-300">
                  {found.map((product) => <li key={product._id} className="wrap-anywhere">{product.name}</li>)}
                </ul>
              </div>
            )}
            {!notListed && <Button type="button" variant="outline" disabled={search.trim().length < 2} onClick={() => setNotListed(true)}>It is not in the list</Button>}
          </div>

          {notListed && (
            <>
              <PhotoField photo={photo} onChange={setPhoto} />
              <ChoiceButtons label="What does it look like?" options={PART_SHAPE_LABELS} value={shape} onChange={(value) => { setShape(value); setChosenKind(null); }} />
              <ChoiceButtons label="Is it for brakes, steering or wheels?" options={PART_SAFETY_LABELS} value={safety} onChange={setSafety} />
              {safety === 'yes' && (
                <Alert variant="warning">You can save it, but it cannot be sold. The wrong part here could hurt someone.</Alert>
              )}

              <CollapsibleSection title="Sizes, motorcycle and tags (optional)">
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    {Object.entries(PART_MEASUREMENT_LABELS).map(([name, label]) => (
                      <Input key={name} label={`${label} (mm)`} type="number" inputMode="decimal" min={0} fullWidth value={measured[name] ?? ''}
                        onChange={(event) => setMeasured((all) => ({ ...all, [name]: event.target.value }))} />
                    ))}
                  </div>
                  <Combobox label="Motorcycle it is for" options={bikeOptions} value={bikeId} onChange={setBikeId} placeholder="If you know it" />
                  <Input label="Tags" value={tagText} onChange={(event) => setTagText(event.target.value)} placeholder="clutch, honda" helperText="Separate with commas" fullWidth />
                  <ChoiceButtons label="Where did it come from?" options={PART_SOURCE_LABELS} value={source} onChange={setSource} />
                </div>
              </CollapsibleSection>

              {shape && (
                <KindPicker label="Is it the same as one of these?" kinds={kinds} isLoading={matches.isLoading} value={chosenKind} onChange={pickKind} />
              )}
              {kind?.product && (
                <Alert variant="info">This kind is now {kind.product.name} ({kind.product.sku}) in the catalogue. Sell that instead if you have it.</Alert>
              )}

              <Input label="Describe it" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Rusty clutch spring, 4 coils" maxLength={150} fullWidth />
              <ChoiceButtons label="Condition" options={PART_CONDITION_LABELS} value={condition} onChange={setCondition} />
              {safety !== 'yes' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label={isAdmin() ? 'Price (₱)' : 'Suggested price (₱)'} type="number" inputMode="decimal" min={0} step="0.01" fullWidth value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    helperText={isAdmin() ? 'Leave empty to decide later' : 'An admin sets the final price'} />
                  {isAdmin() && <Input label="Cost (₱)" type="number" inputMode="decimal" min={0} step="0.01" fullWidth value={cost}
                    onChange={(event) => setCost(event.target.value)} helperText="Leave empty if nobody knows" />}
                </div>
              )}

              {matches.error && <Alert variant="error">{apiErrorMessage(matches.error)}</Alert>}
              {create.error && <Alert variant="error">{apiErrorMessage(create.error, 'It was not saved. Try again.')}</Alert>}
              <div className="space-y-2">
                <Button type="submit" fullWidth size="lg" disabled={missing.length > 0} isLoading={create.isPending}>
                  {safety === 'yes' ? 'Save the record' : isAdmin() && amountOf(price) && safety === 'no' ? 'Put up for sale' : isAdmin() ? 'Save' : 'Send to admin'}
                </Button>
                {missing.length > 0 && <p className="text-center text-sm text-gray-600 dark:text-gray-400">Still needed: {missing.join(', ')}</p>}
              </div>
            </>
          )}
        </form>
      )}
    </Modal>
  );
};

export default PartFormModal;
