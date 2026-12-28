import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useBranchContext } from '../../context/BranchContext';
import { Users, Plus } from 'lucide-react';
import { Button, showToast, PageHeader, EmptyState, SkeletonRows } from '@trevo/ui';
import { staffRole } from '../../components/users/staffRoles';
import { ManagerPinDialog, StaffForm, StaffTable, type UserForm, type UserRecord } from '../../components/users/UserParts';
import { dashboardService } from '../../services/dashboard';
import { call, parseFrappeError } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import SideDrawer from '../../components/layout/SideDrawer';

interface FrappeUserRecord extends UserRecord {
  roles: Array<{ role: string }>;
}

export const UserPage: React.FC = () => {
  const { activeBranchId } = useBranchContext();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [pinTarget, setPinTarget] = useState<UserRecord | null>(null);
  const [managerPin, setManagerPin] = useState('');
  const [managerPinConfirmation, setManagerPinConfirmation] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const [newUser, setNewUser] = useState<UserForm>({
    first_name: '',
    last_name: '',
    email: '',
    role: 'Trevo Cashier',
    password: '',
    enabled: true,
  });
  const originalUser = useRef<UserForm | null>(null);
  const fetchUsers = useCallback(async (isCurrent: () => boolean = () => true) => {
    setLoading(true);
    try {
      const records = await dashboardService.getModuleRecords<UserRecord>('User', activeBranchId);
      if (isCurrent()) {
        setUsers(records);
      }
    } catch {
      if (isCurrent()) {
        setUsers([]);
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    let active = true;
    void fetchUsers(() => active);
    return () => {
      active = false;
    };
  }, [fetchUsers]);

  const openAddDrawer = () => {
    setEditingUser(null);
    setNewUser({ first_name: '', last_name: '', email: '', role: 'Trevo Cashier', password: '', enabled: true });
    setIsDrawerOpen(true);
  };

  const openManagerPinDialog = (user: UserRecord) => {
    setManagerPin('');
    setManagerPinConfirmation('');
    setPinTarget(user);
  };

  const handleSaveManagerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget) return;
    if (!activeBranchId || activeBranchId === 'all') {
      showToast.error('Select one branch before setting a manager PIN.');
      return;
    }

    setSavingPin(true);
    try {
      await call.post('trevo.trevo.api.trevo_refunds.set_manager_pin', {
        branch: activeBranchId,
        manager: pinTarget.name,
        pin: managerPin,
        confirmation: managerPinConfirmation,
      });
      setPinTarget(null);
      setManagerPin('');
      setManagerPinConfirmation('');
      showToast.success('Manager PIN saved. It cannot be viewed later.');
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not save this manager PIN'));
    } finally {
      setSavingPin(false);
    }
  };

  const openEditDrawer = async (user: UserRecord) => {
    setEditingUser(user);
    // The staff list already carries each person's roles. A manager may not read the full User record, so it
    // is only fetched when the list has no staff role for this person.
    let userRole = staffRole(user.roles);
    if (!userRole) {
      try {
        const fullUserRes = await call<FrappeResponse<FrappeUserRecord>>('frappe.client.get', {
          doctype: 'User',
          name: user.name,
        });
        userRole = staffRole(fullUserRes.message.roles);
      } catch {
        // not allowed to read the record: keep the default below
      }
    }
    userRole = userRole ?? 'Trevo Cashier';

    const initialForm = {
      first_name: user.first_name || '',
      last_name: user.last_name || '',
      email: user.email || '',
      role: userRole,
      password: '',
      enabled: user.enabled === 1,
    };
    setNewUser(initialForm);
    originalUser.current = initialForm;
    setIsDrawerOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.email) return;

    if (editingUser && originalUser.current) {
      const original = {
        first_name: (originalUser.current.first_name || '').trim(),
        last_name: (originalUser.current.last_name || '').trim(),
        role: originalUser.current.role,
        enabled: originalUser.current.enabled ? 1 : 0,
      };
      const current = {
        first_name: (newUser.first_name || '').trim(),
        last_name: (newUser.last_name || '').trim(),
        role: newUser.role,
        enabled: newUser.enabled ? 1 : 0,
      };
      if (!newUser.password && JSON.stringify(original) === JSON.stringify(current)) {
        showToast.warning('No changes in document');
        return;
      }
    }

    setSaving(true);
    try {
      await call.post('trevo.trevo.api.trevo_staff.save_staff', {
        email: editingUser ? editingUser.name : newUser.email,
        first_name: newUser.first_name,
        last_name: newUser.last_name,
        role: newUser.role,
        password: newUser.password || undefined,
        enabled: newUser.enabled ? 1 : 0,
        branch: activeBranchId,
        is_new: editingUser ? 0 : 1,
      });
      fetchUsers();
      setIsDrawerOpen(false);
      showToast.success(editingUser ? 'Staff member updated' : 'Staff member added. They can sign in now.');
    } catch (err) {
      console.error('Failed to save User', err);
      showToast.error(parseFrappeError(err, 'Could not save this staff member'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Staff"
        description="People who can sign in, and the roles they have."
        actions={
          <>
          <Button
            onClick={openAddDrawer}
            className="gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add staff</span>
          </Button>
          </>
        }
      />

      {loading ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <SkeletonRows rows={5} />
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="No staff yet"
          text="Add your team and give each person a role for this branch."
          action={
            <Button onClick={openAddDrawer} className="gap-1.5">
              <Plus className="w-4 h-4" />
              <span>Add staff</span>
            </Button>
          }
        />
      ) : (
        <StaffTable users={users} onEdit={openEditDrawer} onSetPin={openManagerPinDialog} />
      )}

      {/* Add/Edit SideDrawer */}
      <SideDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title={editingUser ? 'Edit staff' : 'Add staff'}
      >
        <StaffForm
          values={newUser}
          onChange={setNewUser}
          editing={!!editingUser}
          saving={saving}
          onSubmit={handleSaveUser}
          onCancel={() => setIsDrawerOpen(false)}
        />
      </SideDrawer>

      <ManagerPinDialog
        target={pinTarget}
        pin={managerPin}
        confirmation={managerPinConfirmation}
        saving={savingPin}
        onPinChange={setManagerPin}
        onConfirmationChange={setManagerPinConfirmation}
        onSubmit={handleSaveManagerPin}
        onClose={() => setPinTarget(null)}
      />
    </div>
  );
};

export default UserPage;
