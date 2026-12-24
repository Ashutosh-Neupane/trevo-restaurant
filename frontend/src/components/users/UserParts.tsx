import { STAFF_ROLES, staffRole } from './staffRoles';
import React from 'react';
import { AdminTable } from '../common/AdminTable';
import { Edit2, KeyRound, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@trevo/ui';
import { roleLabel } from '@trevo/core';
import { SearchableSelect } from '../common/SearchableSelect';

export interface UserRecord {
  name: string;
  email: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  user_type?: string;
  enabled?: number;
  roles?: Array<{ role: string }>;
}

export interface UserForm {
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  password: string;
  enabled: boolean;
}

/** An email that may wrap after "@" or a dot, never in the middle of a word. */
const breakableEmail = (email?: string) =>
  (email || '').split(/(?<=[@.])/).map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </React.Fragment>
  ));

const displayRole = (user: UserRecord): string => staffRole(user.roles) ?? user.roles?.[0]?.role ?? 'User';

export const StaffTable: React.FC<{ users: UserRecord[]; onEdit: (user: UserRecord) => void; onSetPin: (user: UserRecord) => void }> = ({ users, onEdit, onSetPin }) => (
  <AdminTable headers={[{ label: 'Staff member' }, { label: 'Email / login ID' }, { label: 'Role' }, { label: 'Actions', right: true }]}>
    {users.map((user) => (
      <tr key={user.name} className="transition-colors hover:bg-gray-50/60">
        <td className="px-5 py-3.5" data-label="Staff member">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-bold uppercase text-primary-700 ring-1 ring-inset ring-primary-100">
              {(user.first_name || user.email || user.name || '?').charAt(0)}
            </div>
            <div className="font-semibold text-gray-900">
              {user.full_name || [user.first_name, user.last_name].filter(Boolean).join(' ') || user.name}
            </div>
          </div>
        </td>
        <td className="phone-subline px-5 py-3.5 font-medium text-gray-600 [overflow-wrap:anywhere]" data-label="Email / login ID">
          <span className="min-w-0">{breakableEmail(user.email)}</span>
        </td>
        <td className="px-5 py-3.5" data-label="Role">
          <Badge variant="outline" className="border-primary/20 bg-primary/10 text-primary text-xs">
            <ShieldCheck className="w-3 h-3 mr-1" />
            {STAFF_ROLES.find((r) => r.value === displayRole(user))?.label ?? roleLabel(displayRole(user))}
          </Badge>
        </td>
        <td className="px-5 py-3.5 text-right" data-label="Actions">
          <div className="flex justify-end gap-1">
            {staffRole(user.roles) === 'Trevo Manager' && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-label={`Set PIN for ${user.full_name || user.name}`}
                title="Set or reset manager PIN"
                onClick={() => onSetPin(user)}
                className="h-11 w-11 cursor-pointer p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              >
                <KeyRound className="w-4 h-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={`Edit ${user.full_name || user.name}`}
              onClick={() => onEdit(user)}
              className="h-11 w-11 cursor-pointer p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
            >
              <Edit2 className="w-4 h-4" />
            </Button>
          </div>
        </td>
      </tr>
    ))}
  </AdminTable>
);

interface StaffFormProps {
  values: UserForm;
  onChange: (values: UserForm) => void;
  editing: boolean;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const StaffForm: React.FC<StaffFormProps> = ({ values, onChange, editing, saving, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-5 text-sm">
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label htmlFor="staff-first-name" className="block font-semibold text-gray-700 mb-1.5">First Name</label>
        <Input
          id="staff-first-name"
          value={values.first_name}
          onChange={(e) => onChange({ ...values, first_name: e.target.value })}
          required
        />
      </div>
      <div>
        <label htmlFor="staff-last-name" className="block font-semibold text-gray-700 mb-1.5">Last Name</label>
        <Input
          id="staff-last-name"
          value={values.last_name}
          onChange={(e) => onChange({ ...values, last_name: e.target.value })}
        />
      </div>
    </div>

    <div>
      <label htmlFor="staff-email" className="block font-semibold text-gray-700 mb-1.5">Email / login ID</label>
      <Input
        id="staff-email"
        type="email"
        value={values.email}
        onChange={(e) => onChange({ ...values, email: e.target.value })}
        required
        disabled={!!editing}
      />
    </div>

    <div>
      <label htmlFor="role" className="block font-semibold text-gray-700 mb-1.5">Role</label>
      <SearchableSelect
        id="role"
        value={values.role}
        onChange={(_, value) => onChange({ ...values, role: value })}
        options={STAFF_ROLES}
      />
    </div>

    <div>
      <label htmlFor="staff-password" className="block font-semibold text-gray-700 mb-1.5">
        {editing ? 'New password' : 'Password'}
      </label>
      <Input
        id="staff-password"
        type="password"
        autoComplete="new-password"
        minLength={8}
        value={values.password}
        onChange={(e) => onChange({ ...values, password: e.target.value })}
        required={!editing}
      />
      <p className="mt-1 text-sm text-gray-500">
        {editing ? 'Leave empty to keep the current one.' : 'At least 8 characters. They sign in with the email and this password.'}
      </p>
    </div>

    <div className="pt-6 flex justify-end gap-3 border-t mt-4 border-gray-100">
      <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" className="bg-primary hover:bg-primary/90 text-white px-6 flex items-center gap-2" disabled={saving}>
        {editing ? 'Save Changes' : 'Add staff'}
      </Button>
    </div>
  </form>
);

interface ManagerPinDialogProps {
  target: UserRecord | null;
  pin: string;
  confirmation: string;
  saving: boolean;
  onPinChange: (pin: string) => void;
  onConfirmationChange: (pin: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const ManagerPinDialog: React.FC<ManagerPinDialogProps> = ({ target, pin, confirmation, saving, onPinChange, onConfirmationChange, onSubmit, onClose }) => (
  <Dialog
    open={!!target}
    onOpenChange={(open) => {
      if (!open && !saving) onClose();
    }}
  >
    <DialogContent className="w-full max-w-sm bg-white">
      <DialogHeader>
        <DialogTitle>Set manager PIN</DialogTitle>
        <DialogDescription>
          {target?.full_name || target?.name} can use this PIN to approve refunds. It is stored as a one-way hash and cannot be viewed.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5 px-6">
          <label htmlFor="manager-pin" className="text-sm font-medium text-gray-800">New PIN</label>
          <Input
            id="manager-pin"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            minLength={4}
            maxLength={6}
            value={pin}
            onChange={(event) => onPinChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="4 to 6 digits"
            required
            disabled={saving}
          />
        </div>
        <div className="space-y-1.5 px-6">
          <label htmlFor="manager-pin-confirm" className="text-sm font-medium text-gray-800">Confirm PIN</label>
          <Input
            id="manager-pin-confirm"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            minLength={4}
            maxLength={6}
            value={confirmation}
            onChange={(event) => onConfirmationChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Enter the PIN again"
            required
            disabled={saving}
          />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" className="cursor-pointer" disabled={saving || pin.length < 4 || confirmation.length < 4}>
            {saving ? 'Saving…' : 'Save PIN'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
);
