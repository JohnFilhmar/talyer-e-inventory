'use client';

import React, { useState } from 'react';
import { User as UserIcon, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Alert } from '@/components/ui/Alert';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { useAssignMechanic, useMechanics } from '@/hooks/useServices';
import { ServiceOrder, isPopulatedServiceUser } from '@/types/service';
import type { User } from '@/types/auth';
import { rankByQuery } from '@/lib/search/rankByQuery';

interface AssignMechanicModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: ServiceOrder;
}

/**
 * AssignMechanicModal component
 *
 * Modal for assigning or reassigning a mechanic to a service order.
 * Shows list of available mechanics with search functionality.
 */
export const AssignMechanicModal: React.FC<AssignMechanicModalProps> = ({
  isOpen,
  onClose,
  order,
}) => {
  const [selectedMechanicId, setSelectedMechanicId] = useState<string>(
    isPopulatedServiceUser(order.assignedTo) ? order.assignedTo._id : ''
  );
  const [searchQuery, setSearchQuery] = useState('');

  const { data: mechanics, isLoading: isLoadingMechanics } = useMechanics();
  const assignMechanicMutation = useAssignMechanic();

  // Same forgiving match as the other searches: every word, any order, typos.
  const filteredMechanics = rankByQuery<User>(mechanics ?? [], searchQuery, (mechanic) => [mechanic.name, mechanic.email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMechanicId) return;

    try {
      await assignMechanicMutation.mutateAsync({
        orderId: order._id,
        payload: {
          mechanicId: selectedMechanicId,
        },
      });

      onClose();
    } catch {
      // Shown from the mutation error in the form.
    }
  };

  const handleClose = () => {
    // Reset to original value
    setSelectedMechanicId(
      isPopulatedServiceUser(order.assignedTo) ? order.assignedTo._id : ''
    );
    setSearchQuery('');
    onClose();
  };

  if (!isOpen) return null;

  // Don't allow assignment for completed or cancelled orders
  const isAssignmentLocked = order.status === 'completed' || order.status === 'cancelled';

  const currentMechanic = isPopulatedServiceUser(order.assignedTo) 
    ? order.assignedTo 
    : null;

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={currentMechanic ? 'Reassign Mechanic' : 'Assign Mechanic'} showCloseButton>
          <form onSubmit={handleSubmit} className="p-4 space-y-4">
            {assignMechanicMutation.error && (
              <Alert variant="error">{apiErrorMessage(assignMechanicMutation.error, 'The mechanic was not assigned.')}</Alert>
            )}

            {/* Order Info */}
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="shrink-0 text-gray-600 dark:text-gray-400">Job Number</span>
                <span className="font-mono font-medium text-gray-900 dark:text-gray-100">
                  {order.jobNumber}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="shrink-0 text-gray-600 dark:text-gray-400">Customer</span>
                <span className="font-medium text-gray-900 dark:text-gray-100">
                  {order.customer?.name || 'Unknown Customer'}
                </span>
              </div>
              {currentMechanic && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="shrink-0 text-gray-600 dark:text-gray-400">Current Mechanic</span>
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {currentMechanic.name}
                  </span>
                </div>
              )}
            </div>

            {isAssignmentLocked ? (
              <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3">
                <p className="text-sm text-yellow-700 dark:text-yellow-400">
                  Mechanic cannot be {currentMechanic ? 'reassigned' : 'assigned'} for {order.status} orders.
                </p>
              </div>
            ) : (
              <>
                {/* Search */}
                <div>
                  <label htmlFor="assign-mechanic-modal-search-mechanics" className="sr-only">Search mechanics</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input id="assign-mechanic-modal-search-mechanics"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search mechanics..."
                      className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
                    />
                  </div>
                </div>

                {/* Mechanics List */}
                <div>
                  <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Select Mechanic
                  </p>
                  {isLoadingMechanics ? (
                    <div className="text-center py-4">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600 mx-auto" />
                      <p className="text-sm text-gray-500 mt-2">Loading mechanics...</p>
                    </div>
                  ) : filteredMechanics.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-4">
                      {searchQuery ? 'No mechanics found matching your search' : 'No mechanics available'}
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto space-y-2 border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                      {filteredMechanics.map((mechanic: User) => (
                        <button
                          key={mechanic._id}
                          type="button"
                          onClick={() => setSelectedMechanicId(mechanic._id)}
                          className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg border text-left transition-colors ${
                            selectedMechanicId === mechanic._id
                              ? 'border-black bg-yellow-100 dark:bg-yellow-900/40'
                              : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-800'
                          }`}
                        >
                          <div className="w-8 h-8 shrink-0 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center">
                            <UserIcon className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={`text-sm font-medium wrap-anywhere ${
                              selectedMechanicId === mechanic._id
                                ? 'text-black dark:text-gray-100'
                                : 'text-gray-900 dark:text-gray-100'
                            }`}>
                              {mechanic.name}
                            </p>
                            {mechanic.email && (
                              <p className="text-xs text-gray-500 wrap-anywhere">
                                {mechanic.email}
                              </p>
                            )}
                          </div>
                          {currentMechanic && currentMechanic._id === mechanic._id && (
                            <span className="ml-auto shrink-0 text-xs text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded">
                              Current
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Warning for reassignment */}
                {currentMechanic && selectedMechanicId && selectedMechanicId !== currentMechanic._id && (
                  <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
                    <p className="text-sm text-blue-700 dark:text-blue-400">
                      <strong>Note:</strong> The job moves to the new mechanic&apos;s list. The previous mechanic
                      will no longer see it, and nobody is notified, so tell them both.
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
              <Button type="button" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
              {!isAssignmentLocked && (
                <Button
                  type="submit"
                  disabled={!selectedMechanicId || assignMechanicMutation.isPending}
                  isLoading={assignMechanicMutation.isPending}
                >
                  {currentMechanic ? 'Reassign' : 'Assign'} Mechanic
                </Button>
              )}
            </div>
          </form>
    </Modal>
  );
};

export default AssignMechanicModal;
