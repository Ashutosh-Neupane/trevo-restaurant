import React from 'react';
import { AdminTable } from '../common/AdminTable';
import { Edit2 } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input } from '@trevo/ui';
import { SearchableSelect } from '../common/SearchableSelect';

export interface AggregatorSetting {
  name?: string;
  aggregator?: string;
  customer?: string;
  price_list?: string;
  mode_of_payment?: string;
  mode_of_payments?: string;
}

export const AggregatorTable: React.FC<{ aggregators: AggregatorSetting[]; onEdit: (item: AggregatorSetting, index: number) => void }> = ({ aggregators, onEdit }) => (
  <AdminTable headers={[{ label: 'Aggregator' }, { label: 'Price List' }, { label: 'Mode of Payment' }, { label: 'Actions', right: true }]}>
    {aggregators.map((item, idx) => {
      const name = item.aggregator || item.customer || item.name || '-';
      const pl = item.price_list || '-';
      const mop = item.mode_of_payments || item.mode_of_payment || '-';
      return (
        <tr key={item.name || `${name}:${pl}:${mop}`} className="hover:bg-gray-50/50 transition-colors">
          <td className="px-5 py-3.5 font-semibold text-gray-900" data-label="Aggregator">{name}</td>
          <td className="px-5 py-3.5" data-label="Price List">{pl}</td>
          <td className="px-5 py-3.5" data-label="Mode of Payment">{mop}</td>
          <td className="px-5 py-3.5 text-right" data-label="Actions">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(item, idx)}
              className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              title="Edit Aggregator"
              aria-label={`Edit ${name}`}
            >
              <Edit2 className="w-4 h-4" />
            </Button>
          </td>
        </tr>
      );
    })}
  </AdminTable>
);

interface AddProps {
  open: boolean;
  name: string;
  saving: boolean;
  onNameChange: (name: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const AddAggregatorDialog: React.FC<AddProps> = ({ open, name, saving, onNameChange, onSubmit, onClose }) => (
  <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-md bg-white p-6 rounded-xl border border-gray-200 shadow-xl" onClose={() => onClose()}>
      <DialogHeader>
        <DialogTitle className="text-lg font-bold text-gray-900">Add Aggregator</DialogTitle>
      </DialogHeader>
      <form onSubmit={onSubmit} className="space-y-4 text-sm mt-4">
        <div>
          <label htmlFor="add-aggregator-name" className="block font-semibold text-gray-700 mb-1.5">
            Aggregator Name <span className="text-red-500">*</span>
          </label>
          <Input
            id="add-aggregator-name"
            placeholder="e.g. Swiggy, Zomato"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            required
          />
        </div>

        <div className="pt-6 flex justify-end gap-3 border-t mt-6 border-gray-100">
          <Button type="button" variant="outline" onClick={() => onClose()} disabled={saving} className="font-semibold">
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-semibold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed">
            <span>Save</span>
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
);

interface EditProps {
  open: boolean;
  form: AggregatorSetting;
  setEditForm: React.Dispatch<React.SetStateAction<AggregatorSetting>>;
  priceLists: { name: string }[];
  modesOfPayment: { name: string }[];
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const EditAggregatorDialog: React.FC<EditProps> = ({ open, form, setEditForm, priceLists, modesOfPayment, saving, onSubmit, onClose }) => (
  <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-md bg-white p-6 rounded-xl border border-gray-200 shadow-xl" onClose={() => onClose()}>
      <DialogHeader>
        <DialogTitle className="text-lg font-bold text-gray-900">Edit Aggregator</DialogTitle>
      </DialogHeader>
      <form onSubmit={onSubmit} className="space-y-4 text-sm mt-4">
        <div>
          <label htmlFor="edit-aggregator-name" className="block font-semibold text-gray-700 mb-1.5">
            Aggregator Name <span className="text-red-500">*</span>
          </label>
          <Input
            id="edit-aggregator-name"
            value={form.aggregator}
            onChange={(e) => setEditForm(p => ({ ...p, aggregator: e.target.value, customer: e.target.value }))}
            required
          />
        </div>

        <div>
          <label htmlFor="edit_price_list" className="block font-semibold text-gray-700 mb-1.5">Price List</label>
          <SearchableSelect
            id="edit_price_list"
            value={form.price_list || ''}
            onChange={(_, val) => setEditForm(p => ({ ...p, price_list: val }))}
            options={[
              { value: '', label: 'Select price list…' },
              ...priceLists.map(pl => ({ value: pl.name, label: pl.name }))
            ]}
            placeholder="Select price list…"
          />
        </div>

        <div>
          <label htmlFor="edit_mode_of_payment" className="block font-semibold text-gray-700 mb-1.5">Mode of Payment</label>
          <SearchableSelect
            id="edit_mode_of_payment"
            value={form.mode_of_payment || ''}
            onChange={(_, val) => setEditForm(p => ({ ...p, mode_of_payment: val, mode_of_payments: val }))}
            options={[
              { value: '', label: 'Select payment method…' },
              ...modesOfPayment.map(mop => ({ value: mop.name, label: mop.name }))
            ]}
            placeholder="Select payment method…"
          />
        </div>

        <div className="pt-6 flex justify-end gap-3 border-t mt-6 border-gray-100">
          <Button type="button" variant="outline" onClick={() => onClose()} disabled={saving} className="font-semibold">
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-semibold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed">
            <span>Save</span>
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
);
