import React from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input } from '@trevo/ui';
import { Switch } from '../ui/switch';
import { SearchableSelect } from '../common/SearchableSelect';
import type { PosProfileOptions } from './profileTypes';

export interface AddProfileValues {
  name: string;
  company: string;
  warehouse: string;
  branch: string;
  custom_kot_naming_series: string;
  selling_price_list: string;
  print_format: string;
  applicable_for_users: { user: string; default: number }[];
  payments: { mode_of_payment: string; default: number }[];
}

interface AddProfileFormProps {
  form: AddProfileValues;
  setForm: React.Dispatch<React.SetStateAction<AddProfileValues>>;
  options: PosProfileOptions;
  isMultiBranch: boolean;
  activeBranchId: string;
  branches: { name: string }[];
  saving: boolean;
  getRowKey: (row: object) => string | number;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const AddProfileForm: React.FC<AddProfileFormProps> = ({ form, setForm, options, isMultiBranch, activeBranchId, branches, saving, getRowKey, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-6 text-sm">
    <div>
      <label htmlFor="add_profile_name" className="block font-semibold text-gray-700 mb-1.5">Profile Name <span className="text-red-500">*</span></label>
      <Input id="add_profile_name" required value={form.name} onChange={e => setForm({...form, name: e.target.value})} />
    </div>
    <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
      <div>
        <label htmlFor="add_profile_company" className="block font-semibold text-gray-700 mb-1.5">Company <span className="text-red-500">*</span></label>
        <SearchableSelect
          id="add_profile_company"
          value={form.company}
          onChange={(_, val) => setForm({...form, company: val})}
          options={[
            { value: '', label: 'Select Company' },
            ...options.companies.map((c) => ({ value: c.name, label: c.name }))
          ]}
          placeholder="Select Company"
        />
      </div>
      {isMultiBranch && <div>
        <label htmlFor="add_profile_branch" className="block font-semibold text-gray-700 mb-1.5">Branch</label>
        {activeBranchId === 'all' ? (
          <SearchableSelect
            id="add_profile_branch"
            value={form.branch}
            onChange={(_, val) => setForm({...form, branch: val})}
            options={[
              { value: '', label: 'Select Branch' },
              ...branches.map((b) => ({ value: b.name, label: b.name }))
            ]}
            placeholder="Select Branch"
          />
        ) : (
          <Input id="add_profile_branch" value={form.branch} disabled />
        )}
      </div>}
    </div>
    <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
      <div>
        <label htmlFor="add_profile_warehouse" className="block font-semibold text-gray-700 mb-1.5">Warehouse</label>
        <SearchableSelect
          id="add_profile_warehouse"
          value={form.warehouse}
          onChange={(_, val) => setForm({...form, warehouse: val})}
          options={[
            { value: '', label: 'Select Warehouse' },
            ...options.warehouses.map((w) => ({ value: w.name, label: w.name }))
          ]}
          placeholder="Select Warehouse"
        />
      </div>
      <div>
        <label htmlFor="add_profile_kot_naming_series" className="block font-semibold text-gray-700 mb-1.5">KOT Naming Series</label>
        <Input id="add_profile_kot_naming_series" value={form.custom_kot_naming_series} onChange={e => setForm({...form, custom_kot_naming_series: e.target.value})} placeholder="e.g. KOT-.YYYY.-" />
      </div>
    </div>
    <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
      <div>
        <label htmlFor="add_profile_price_list" className="block font-semibold text-gray-700 mb-1.5">Price List</label>
        <Input id="add_profile_price_list" value={form.selling_price_list} onChange={e => setForm({...form, selling_price_list: e.target.value})} placeholder="Standard Selling" />
      </div>
      <div>
        <label htmlFor="add_profile_print_format" className="block font-semibold text-gray-700 mb-1.5">Print Format</label>
        <Input id="add_profile_print_format" value={form.print_format} onChange={e => setForm({...form, print_format: e.target.value})} placeholder="Default" />
      </div>
    </div>

    <div role="group" aria-labelledby="add_profile_staff_label">
      <div className="flex items-center justify-between mb-2">
        <p id="add_profile_staff_label" className="font-semibold text-gray-700">Staff who can use this counter</p>
      </div>
      <div className="space-y-2 mb-3">
        {form.applicable_for_users.map((row, idx) => (
          <div key={getRowKey(row)} className="flex gap-2 items-center">
            <div className="flex-1">
              <SearchableSelect
                id={`add_user_${idx}`}
                value={row.user}
                onChange={(_, val) => {
                  const newRows = [...form.applicable_for_users];
                  newRows[idx].user = val;
                  setForm({...form, applicable_for_users: newRows});
                }}
                options={[
                  { value: '', label: 'Select staff' },
                  ...options.users.map((u) => ({ value: u.name, label: u.full_name || u.name }))
                ]}
                placeholder="Select staff"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-600">
              <Switch
                checked={row.default === 1}
                onCheckedChange={checked => {
                  const newRows = [...form.applicable_for_users];
                  newRows[idx].default = checked ? 1 : 0;
                  setForm({...form, applicable_for_users: newRows});
                }}
              />
              <span>Default</span>
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove row" className="-m-2 shrink-0 text-gray-400 hover:text-red-500" onClick={() => {
              const newRows = form.applicable_for_users.filter((_, i) => i !== idx);
              setForm({...form, applicable_for_users: newRows});
            }}><X className="w-4 h-4" /></Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="text-primary border-primary/20 hover:bg-primary/5 text-xs flex items-center gap-1"
        onClick={() => setForm({...form, applicable_for_users: [...form.applicable_for_users, {user:'', default:0}]})}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add staff</span>
      </Button>
    </div>

    <div role="group" aria-labelledby="add_profile_payment_label">
      <div className="flex items-center justify-between mb-2">
        <p id="add_profile_payment_label" className="font-semibold text-gray-700">Mode of Payment</p>
      </div>
      <div className="space-y-2 mb-3">
        {form.payments.map((row, idx) => (
          <div key={getRowKey(row)} className="flex gap-2 items-center">
            <div className="flex-1">
              <SearchableSelect
                id={`add_payment_${idx}`}
                value={row.mode_of_payment}
                onChange={(_, val) => {
                  const newRows = [...form.payments];
                  newRows[idx].mode_of_payment = val;
                  setForm({...form, payments: newRows});
                }}
                options={[
                  { value: '', label: 'Select Payment Mode' },
                  ...options.payments.map((p) => ({ value: p.name, label: p.name }))
                ]}
                placeholder="Select Payment Mode"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-600">
              <Switch
                checked={row.default === 1}
                onCheckedChange={checked => {
                  const newRows = [...form.payments];
                  newRows[idx].default = checked ? 1 : 0;
                  setForm({...form, payments: newRows});
                }}
              />
              <span>Default</span>
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove row" className="-m-2 shrink-0 text-gray-400 hover:text-red-500" onClick={() => {
              const newRows = form.payments.filter((_, i) => i !== idx);
              setForm({...form, payments: newRows});
            }}><X className="w-4 h-4" /></Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="text-primary border-primary/20 hover:bg-primary/5 text-xs flex items-center gap-1"
        onClick={() => setForm({...form, payments: [...form.payments, {mode_of_payment:'', default:0}]})}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Payment</span>
      </Button>
    </div>

    <div className="pt-6 flex justify-end gap-3 border-t border-gray-100">
      <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-white">
        Save
      </Button>
    </div>
  </form>
);
