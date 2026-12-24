import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, showToast } from '@trevo/ui';
import { getCurrencySymbol } from '@trevo/core';
import { SearchableSelect } from '../common/SearchableSelect';
import { MenuBulkUpload } from '../common/MenuBulkUpload';
import type { DishItem, MenuItemRow, NewMenuForm } from './menuTypes';

interface MenuFormProps {
  newMenu: NewMenuForm;
  setNewMenu: React.Dispatch<React.SetStateAction<NewMenuForm>>;
  isMultiBranch: boolean;
  branchOptions: { name: string; title?: string }[];
  newMenuRows: MenuItemRow[];
  setNewMenuRows: React.Dispatch<React.SetStateAction<MenuItemRow[]>>;
  allItems: DishItem[];
  createEmptyRow: () => MenuItemRow;
  saving: boolean;
  onCreateDishForRow: (index: number) => void;
  onBulkUploadParsed: (rows: { name: string; course: string; price: number }[]) => Promise<void>;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

/** The add menu form: name, branch, price list and the dishes with their menu price. */
export const MenuForm: React.FC<MenuFormProps> = ({ newMenu, setNewMenu, isMultiBranch, branchOptions, newMenuRows, setNewMenuRows, allItems, createEmptyRow, saving, onCreateDishForRow, onBulkUploadParsed, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-5 text-sm">
    <div>
      <label htmlFor="new-menu-name" className="block font-semibold text-gray-700 mb-1.5">Menu Name <span className="text-red-500">*</span></label>
      <Input
        id="new-menu-name"
        value={newMenu.menu_name}
        onChange={(e) => setNewMenu({ ...newMenu, menu_name: e.target.value })}
        required
        className="font-medium"
      />
    </div>

    {isMultiBranch && <div>
      <label htmlFor="branch" className="block font-semibold text-gray-700 mb-1.5">Branch <span className="text-red-500">*</span></label>
      <SearchableSelect
        id="branch"
        value={newMenu.branch}
        onChange={(_, value) => setNewMenu({ ...newMenu, branch: value })}
        options={branchOptions.map(b => ({ value: b.name, label: b.title || b.name }))}
        placeholder="Select branch…"
      />
    </div>}

    {/* Menu Items Section */}
    <div className="space-y-4 pt-2">
      <div className="flex flex-col">
        <p className="block font-semibold text-gray-700 text-sm">
          Menu Items <span className="text-red-500">*</span>
        </p>
        <span className="text-sm text-gray-600 mt-0.5">
          Add items and set custom price for this menu
        </span>
      </div>

      <div className="space-y-3">
        {/* Header Row */}
        <div className="flex gap-3 text-[13px] font-semibold text-gray-500 uppercase tracking-wider">
          <div className="flex-[3]">Item</div>
          <div className="flex-[1.5]">Price ({getCurrencySymbol()})</div>
          {newMenuRows.length > 1 && <div className="w-9 shrink-0"></div>}
        </div>

        {newMenuRows.map((row, index) => {
          const options = [
            ...allItems.map(i => ({ value: i.name, label: i.item_name || i.name })),
            { value: 'CREATE_NEW_ITEM', label: '+ Create New Item' }
          ];

          return (
            <div key={row.id} className="flex items-center gap-3 relative" style={{ zIndex: 50 - index }}>
              <div className="flex-[3]">
                <SearchableSelect
                  id={`row-item-${index}`}
                  value={row.item}
                  options={options}
                  placeholder="Select item…"
                  onChange={(_, value) => {
                    if (value === 'CREATE_NEW_ITEM') {
                      onCreateDishForRow(index);
                    } else {
                      const isDup = newMenuRows.some((r, rIdx) => r.item === value && rIdx !== index);
                      if (isDup) {
                        showToast.error("This item is already added to this menu");
                        return;
                      }

                      const selectedItem = allItems.find(i => i.name === value);
                      const updatedRows = [...newMenuRows];
                      updatedRows[index] = {
                        ...updatedRows[index],
                        item: value,
                        item_name: selectedItem ? selectedItem.item_name : '',
                        price: selectedItem?.standard_rate || '',
                      };
                      setNewMenuRows(updatedRows);
                    }
                  }}
                />
              </div>

              <div className="flex-[1.5]">
                <Input
                  type="number"
                  min={0}
                  value={row.price}
                  placeholder="0.00"
                  onChange={(e) => {
                    const updatedRows = [...newMenuRows];
                    updatedRows[index] = {
                      ...updatedRows[index],
                      price: e.target.value === '' ? '' : parseFloat(e.target.value) || 0,
                    };
                    setNewMenuRows(updatedRows);
                  }}
                  required
                  className="w-full text-sm bg-white"
                />
              </div>

              {newMenuRows.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setNewMenuRows(newMenuRows.filter((_, idx) => idx !== index));
                  }}
                  className="h-11 w-11 shrink-0 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                  title="Delete Row"
                  aria-label="Delete row"
                >
                  <Trash2 className="w-5 h-5" />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={() => setNewMenuRows([...newMenuRows, createEmptyRow()])}
        className="w-full py-2 border-dashed border-primary text-primary hover:bg-primary/5 flex items-center justify-center gap-1.5 text-xs font-semibold"
      >
        <Plus className="w-4 h-4" />
        <span>Add Item</span>
      </Button>
    </div>

    {/* Bulk Upload Section */}
    <div className="pt-4 border-t border-gray-100">
      <MenuBulkUpload
        onItemsParsed={onBulkUploadParsed}
        title="Bulk Upload (Optional)"
        subtitle="Import items from a CSV file"
      />
    </div>

    <div className="pt-6 flex justify-end gap-3 border-t mt-8 border-gray-100">
      <Button type="button" variant="outline" onClick={onCancel} className="font-semibold" disabled={saving}>Cancel</Button>
      <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-semibold shadow-xs flex items-center gap-2">
        Create Menu
      </Button>
    </div>
  </form>
);
