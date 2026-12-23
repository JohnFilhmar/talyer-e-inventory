'use client';

import React from 'react';
import { ROLE_DISPLAY, type User, type UserRole } from '@/types/user';

interface UserTableProps {
  users: User[];
  isLoading?: boolean;
  currentUserId?: string;
  onEdit: (user: User) => void;
  onToggleActive: (user: User) => void;
  onChangePassword: (user: User) => void;
}

/**
 * Get role badge styling
 */
function getRoleBadgeClass(role: UserRole): string {
  const colorMap: Record<UserRole, string> = {
    admin: 'bg-purple-100 text-purple-800',
    salesperson: 'bg-blue-100 text-blue-800',
    mechanic: 'bg-green-100 text-green-800',
    customer: 'bg-gray-100 text-gray-800',
  };
  return colorMap[role] || 'bg-gray-100 text-gray-800';
}

type UserActionsProps = Pick<UserTableProps, 'onEdit' | 'onToggleActive' | 'onChangePassword'> & {
  user: User;
  isCurrentUser: boolean;
};

/** Edit, password and activate buttons, shared by the table row and the phone card. */
function UserActions({ user, isCurrentUser, onEdit, onToggleActive, onChangePassword }: UserActionsProps) {
  return (
    <div className="flex justify-end gap-1">
      {/* Edit Button */}
      <button
        onClick={() => onEdit(user)}
        className="p-2.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
        title="Edit user"
          aria-label={`Edit ${user.name}`}
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
      </button>

      {/* Change Password Button */}
      <button
        onClick={() => onChangePassword(user)}
        className="p-2.5 text-gray-500 hover:text-yellow-600 hover:bg-yellow-50 rounded transition-colors"
        title="Change password"
          aria-label={`Change password of ${user.name}`}
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
        </svg>
      </button>

      {/* Toggle Active Button - Don't allow deactivating yourself */}
      {!isCurrentUser && (
        <button
          onClick={() => onToggleActive(user)}
          className={`p-2.5 rounded transition-colors ${
            user.isActive
              ? 'text-gray-500 hover:text-red-600 hover:bg-red-50'
              : 'text-gray-500 hover:text-green-600 hover:bg-green-50'
          }`}
          title={user.isActive ? 'Deactivate user' : 'Activate user'}
            aria-label={`${user.isActive ? 'Deactivate' : 'Activate'} ${user.name}`}
        >
          {user.isActive ? (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
            </svg>
          ) : (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}

/**
 * UserTable component
 * 
 * Displays a table of users with action buttons
 */
export const UserTable: React.FC<UserTableProps> = ({
  users,
  isLoading,
  currentUserId,
  onEdit,
  onToggleActive,
  onChangePassword,
}) => {
  if (isLoading) {
    return (
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="animate-pulse">
          <div className="h-12 bg-gray-100 border-b border-gray-200" />
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-16 border-b border-gray-100">
              <div className="flex items-center px-6 py-4 gap-4">
                <div className="h-4 bg-gray-200 rounded w-1/4" />
                <div className="h-4 bg-gray-200 rounded w-1/4" />
                <div className="h-4 bg-gray-200 rounded w-1/6" />
                <div className="h-4 bg-gray-200 rounded w-1/6" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (users.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-8 text-center">
        <svg
          className="w-16 h-16 mx-auto text-gray-300 mb-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
          />
        </svg>
        <h3 className="text-lg font-medium text-gray-900 mb-1">No users found</h3>
        <p className="text-gray-500">
          Try adjusting your search or filter criteria.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg shadow overflow-hidden">
      {/* Phones and small tablets: five columns do not fit, so each user is a card. */}
      <ul className="lg:hidden divide-y divide-gray-200">
        {users.map((user) => (
          <li key={user._id} className="space-y-3 p-4">
            <div className="min-w-0 wrap-anywhere">
              <p className="font-medium text-gray-900">
                {user.name}
                {user._id === currentUserId && <span className="ml-2 text-xs text-gray-500">(You)</span>}
              </p>
              <p className="text-sm text-gray-600">{user.email}</p>
              {user.branch?.name && <p className="text-sm text-gray-600">{user.branch.name}</p>}
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${getRoleBadgeClass(user.role)}`}>
                  {ROLE_DISPLAY[user.role].label}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    user.isActive ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                  }`}
                >
                  {user.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <UserActions
                user={user}
                isCurrentUser={user._id === currentUserId}
                onEdit={onEdit}
                onToggleActive={onToggleActive}
                onChangePassword={onChangePassword}
              />
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden lg:block overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                User
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Role
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Branch
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Status
              </th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {users.map((user) => {
              const isCurrentUser = user._id === currentUserId;
              const roleInfo = ROLE_DISPLAY[user.role];

              return (
                <tr
                  key={user._id}
                  className={`hover:bg-gray-50 ${!user.isActive ? 'bg-gray-50/50' : ''}`}
                >
                  {/* User Info */}
                  <td className="px-6 py-4 wrap-anywhere">
                    <div className="flex items-center">
                      <div className="shrink-0 h-10 w-10">
                        <div className={`h-10 w-10 rounded-full flex items-center justify-center text-white font-medium ${user.isActive ? 'bg-yellow-500' : 'bg-gray-400'}`}>
                          {user.name.charAt(0).toUpperCase()}
                        </div>
                      </div>
                      <div className="ml-4">
                        <div className="text-sm font-medium text-gray-900">
                          {user.name}
                          {isCurrentUser && (
                            <span className="ml-2 text-xs text-gray-500">(You)</span>
                          )}
                        </div>
                        <div className="text-sm text-gray-500">{user.email}</div>
                      </div>
                    </div>
                  </td>

                  {/* Role */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getRoleBadgeClass(user.role)}`}>
                      {roleInfo.label}
                    </span>
                  </td>

                  {/* Branch */}
                  <td className="px-6 py-4 text-sm text-gray-500">
                    {user.branch?.name || (
                      <span className="text-gray-500">None</span>
                    )}
                  </td>

                  {/* Status */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        user.isActive
                          ? 'bg-green-100 text-green-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {user.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>

                  {/* Actions */}
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <UserActions user={user} isCurrentUser={isCurrentUser} onEdit={onEdit} onToggleActive={onToggleActive} onChangePassword={onChangePassword} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default UserTable;
