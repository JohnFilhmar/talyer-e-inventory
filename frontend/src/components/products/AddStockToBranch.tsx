'use client';

import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AddStockModal } from '@/components/stock';
import { useBranches } from '@/hooks/useBranches';
import { useActiveSuppliers } from '@/hooks/useSuppliers';
import { useRestock, useStockByProduct } from '@/hooks/useStock';
import { toRestockPayload } from '@/lib/stock/restockPayload';
import { isPopulatedStockBranch } from '@/types/stock';
import type { ProductSearchResult } from '@/types/product';

interface AddStockToBranchProps {
  /** The product being stocked; the form is locked to it. */
  product: Pick<ProductSearchResult, '_id' | 'name' | 'sku' | 'sellingPrice'>;
}

/**
 * "Add Stock to Branch" button and form for the product page. Admins only: it
 * sends a cost price, which the API accepts from admins alone. The branch
 * dropdown offers only active branches that have no stock of this product yet;
 * a branch that has some is topped up with + on its row instead.
 */
export function AddStockToBranch({ product }: AddStockToBranchProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { data: productStock } = useStockByProduct(product._id);
  const { data: branchesData } = useBranches({ active: 'true', limit: 100 });
  const { data: suppliers = [] } = useActiveSuppliers();
  const restock = useRestock();

  const openBranches = useMemo(() => {
    const stocked = new Set(
      (productStock?.branches ?? []).map((row) =>
        isPopulatedStockBranch(row.branch) ? row.branch._id : String(row.branch)
      )
    );
    return (branchesData?.data ?? []).filter((branch) => !stocked.has(branch._id));
  }, [productStock, branchesData]);

  const close = () => {
    setIsOpen(false);
    restock.reset();
  };

  return (
    <>
      <Button
        variant="primary"
        size="sm"
        onClick={() => setIsOpen(true)}
        disabled={openBranches.length === 0}
        title={openBranches.length === 0 ? 'Every branch has this product. Use + on its row to add more.' : undefined}
      >
        <Plus className="w-4 h-4 mr-1" />
        Add Stock to Branch
      </Button>

      {/* Mounted only while open, so the form starts from this product each time. */}
      {isOpen && (
        <AddStockModal
          isOpen
          onClose={close}
          branches={openBranches}
          suppliers={suppliers}
          product={product}
          canSetCost
          onSubmit={async (data) => {
            await restock.mutateAsync(toRestockPayload(data, true));
          }}
          isLoading={restock.isPending}
          error={restock.error}
        />
      )}
    </>
  );
}
