import React, { useState, useEffect } from 'react';
import { Card, Spinner } from '@trevo/ui';
import { getLoggedUser, getUserRoles } from '@trevo/core';

/** Who may open the manager app: managers, and the owner (Trevo Admin / System Manager / Administrator). */
export const MANAGER_APP_ROLES = ['Trevo Manager', 'Trevo Admin', 'System Manager', 'Administrator'];

interface RoleGuardProps {
  children: React.ReactNode;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({ children }) => {
  const [hasRole, setHasRole] = useState<boolean | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    if (!needsLogin) return;
    const redirectTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.location.replace(`/login?redirect-to=${encodeURIComponent(redirectTo)}`);
  }, [needsLogin]);

  useEffect(() => {
    const checkUserRole = async () => {
      try {
        const userId = await getLoggedUser();
        if (!userId) {
          setNeedsLogin(true);
          return;
        }

        const roles = await getUserRoles(userId);
        setHasRole(MANAGER_APP_ROLES.some((role) => roles.roles.includes(role)));
      } catch (e) {
        console.error('Failed to check user role', e);
        setHasRole(false);
      } finally {
        setIsLoading(false);
      }
    };

    checkUserRole();
  }, []);

  if (isLoading || needsLogin) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Spinner />
      </div>
    );
  }

  if (!hasRole) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 p-4">
        <Card className="w-full max-w-md">
          <div className="p-6 text-center">
            <h2 className="text-lg font-semibold text-gray-900 mb-2">Access Denied</h2>
            <p className="text-gray-600">
              You need the Restaurant Manager role to access this section.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
};
