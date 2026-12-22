'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Navbar } from '@/components/layouts/Navbar';
import { OfflineBanner } from '@/components/offline/OfflineBanner';
import { Spinner } from '@/components/ui/Spinner';
import { useAuthStore } from '@/stores/authStore';
import { BranchProvider } from '@/providers/BranchProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { canOpenPage } from '@/lib/auth/pageAccess';

/**
 * Protected layout component
 * 
 * Features:
 * - Authentication check on mount
 * - Loading state while checking auth
 * - Redirect to login if not authenticated
 * - Page lock by role (lib/auth/pageAccess.ts)
 * - Navbar for authenticated users
 * - BranchProvider for current user's branch context
 */
export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, isLoading, isInitialized, initialize } = useAuthStore();

  // Initialize auth state on mount
  useEffect(() => {
    if (!isInitialized) {
      initialize();
    }
  }, [isInitialized, initialize]);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (isInitialized && !isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, isLoading, isInitialized, router]);

  // Show loading state while initializing
  if (!isInitialized || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="text-center">
          <Spinner size="lg" />
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  // Don't render content if not authenticated
  if (!isAuthenticated) {
    return null;
  }

  // Not rendering the page also keeps it from asking the API for anything.
  const allowed = canOpenPage(pathname, user?.role);

  return (
    <BranchProvider>
      <ToastProvider>
        <div className="min-h-screen bg-gray-50">
          <Navbar />
          <OfflineBanner />
          <main className="py-6">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              {allowed ? (
                children
              ) : (
                <div className="py-16 text-center">
                  <h1 className="text-2xl font-bold text-black">You do not have access to this page</h1>
                  <p className="mt-2 text-gray-600">Ask an admin if you need it for your work.</p>
                  {canOpenPage('/dashboard', user?.role) && (
                    <Link href="/dashboard" className="mt-6 inline-block font-medium text-yellow-600 hover:text-yellow-500">
                      Go to your dashboard
                    </Link>
                  )}
                </div>
              )}
            </div>
          </main>
        </div>
      </ToastProvider>
    </BranchProvider>
  );
}
