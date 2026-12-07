'use client';

import React, { useCallback, useState } from 'react';
import { ScanLine } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import { useProductLookup } from '@/hooks/useProducts';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import type { ProductLookupResult } from '@/types/product';
import { ScannedProductCard } from './ScannedProductCard';

const RECENT_LIMIT = 5;

interface QuickScanModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Fast product check: a live barcode scanner beside the last product it found.
 *
 * Each successful scan replaces the showcase and joins a short recent list, so
 * staff can scan item after item without leaving the panel. A code that matches
 * nothing keeps the previous product on screen and says why. A typed code works
 * the same way, for desktops without a camera. What each role sees is decided
 * by the API (see ScannedProductCard).
 */
export function QuickScanModal({ isOpen, onClose }: QuickScanModalProps) {
  const lookup = useProductLookup();
  const [current, setCurrent] = useState<ProductLookupResult | null>(null);
  const [recent, setRecent] = useState<ProductLookupResult[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [typedCode, setTypedCode] = useState('');

  const { mutate, isPending } = lookup;
  const find = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code || isPending) return;
      setMessage(null);
      mutate(code, {
        onSuccess: (result) => {
          setCurrent(result);
          setRecent((list) =>
            [result, ...list.filter((item) => item.product._id !== result.product._id)].slice(0, RECENT_LIMIT)
          );
        },
        onError: (error) => setMessage(apiErrorMessage(error, `Nothing found for "${code}"`)),
      });
    },
    [mutate, isPending]
  );

  const handleClose = () => {
    setCurrent(null);
    setRecent([]);
    setMessage(null);
    setTypedCode('');
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="full" title="Quick scan">
      <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-3">
          <BarcodeScanner onScan={find} onClose={handleClose} hint="Point at a barcode. Each match shows on the right." />
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              find(typedCode);
              setTypedCode('');
            }}
          >
            <div className="flex-1">
              <Input
                aria-label="Barcode or SKU"
                placeholder="Or type a barcode or SKU"
                value={typedCode}
                onChange={(event) => setTypedCode(event.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" disabled={isPending || !typedCode.trim()}>
              Find
            </Button>
          </form>
        </div>

        <div className="space-y-4" aria-live="polite">
          {isPending && <p className="text-sm text-gray-500 dark:text-gray-400">Looking up…</p>}
          {message && <Alert variant="warning">{message}</Alert>}
          {current ? (
            <ScannedProductCard result={current} />
          ) : (
            !isPending && (
              <div className="flex flex-col items-center justify-center text-center py-12 text-gray-500 dark:text-gray-400">
                <ScanLine className="w-8 h-8 mb-2" />
                <p className="text-sm">Scan a barcode to see the product, its price and stock.</p>
              </div>
            )
          )}

          {recent.length > 1 && (
            <div>
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Recent scans</p>
              <ul className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
                {recent.map((item) => (
                  <li key={item.product._id}>
                    <button
                      type="button"
                      onClick={() => setCurrent(item)}
                      aria-current={item.product._id === current?.product._id ? 'true' : undefined}
                      className="w-full text-left px-3 py-2 text-sm flex justify-between gap-2 hover:bg-gray-100 dark:hover:bg-gray-800 aria-[current=true]:font-semibold"
                    >
                      <span className="truncate text-black dark:text-gray-100">{item.product.name}</span>
                      <span className="shrink-0 text-gray-500 dark:text-gray-400">{item.stock.totalAvailable} avail.</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
