import React from 'react';
import { Button, Input } from '@trevo/ui';

export interface AddBranchValues {
  branchName: string;
  tables: string;
  invoicePrefix: string;
  address: string;
}

interface AddBranchFormProps {
  addForm: AddBranchValues;
  setAddForm: React.Dispatch<React.SetStateAction<AddBranchValues>>;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const AddBranchForm: React.FC<AddBranchFormProps> = ({ addForm, setAddForm, saving, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-6 text-sm">
    <div>
      <label htmlFor="add-branch-name" className="block font-semibold text-gray-700 mb-1.5">Branch Name <span className="text-red-500">*</span></label>
      <Input id="add-branch-name" required value={addForm.branchName} onChange={e => setAddForm({ ...addForm, branchName: e.target.value })} placeholder="e.g. Main Branch" />
    </div>
    <div className="grid grid-cols-1 gap-x-4 gap-y-6 min-[480px]:grid-cols-2">
      <div>
        <label htmlFor="add-tables" className="block font-semibold text-gray-700 mb-1.5">Tables</label>
        <Input id="add-tables" type="number" min={0} max={100} value={addForm.tables} onChange={e => setAddForm({ ...addForm, tables: e.target.value })} />
      </div>
      <div>
        <label htmlFor="add-invoice-prefix" className="block font-semibold text-gray-700 mb-1.5">Bill prefix (optional)</label>
        <Input id="add-invoice-prefix" value={addForm.invoicePrefix} onChange={e => setAddForm({ ...addForm, invoicePrefix: e.target.value })} placeholder="Made from the name" />
      </div>
    </div>
    <p className="text-sm text-gray-600">
      The new branch gets its own books (cost center), stock room, tables, menu and counter, copied from your first branch. It has no kitchen:
      everything is served from the counter. Add staff to it in Staff.
    </p>
    <p className="text-sm text-gray-600">
      One company, one PAN: the bills of every branch show the PAN of your company (Settings → Restaurant details). Each branch has
      its own cost center, so profit is still shown branch by branch.
    </p>
    <div>
      <label htmlFor="add-branch-address" className="block font-semibold text-gray-700 mb-1.5">Address (Optional)</label>
      <Input id="add-branch-address" value={addForm.address} onChange={e => setAddForm({ ...addForm, address: e.target.value })} />
    </div>
    <div className="grid grid-cols-2 gap-3 border-t border-gray-100 pt-6 min-[480px]:flex min-[480px]:justify-end">
      <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-white">
        Save
      </Button>
    </div>
  </form>
);
