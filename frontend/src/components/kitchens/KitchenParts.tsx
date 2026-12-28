import React from 'react';
import { AdminTable } from '../common/AdminTable';
import { AlertTriangle, Edit2, Plus, Trash2 } from 'lucide-react';
import { Button, Input, Switch, showToast } from '@trevo/ui';
import { SearchableSelect } from '../common/SearchableSelect';
import { createEmptyItemGroupRow } from './kitchenModel';
import type { KitchenOverview, LostDish, RoutedDish } from '../../services/kitchens';

interface ItemGroupRecord {
  item_group: string;
}

export interface ProductionUnitRecord {
  name: string;
  production?: string;
  production_unit_name?: string;
  branch?: string;
  /** 1 when the kitchen is switched off: no tickets are made for it. */
  disable?: number;
  item_groups?: ItemGroupRecord[] | string;
}

export interface ItemGroupRow {
  id: string;
  item_group: string;
}

export interface KitchenFormValues {
  production_unit_name: string;
  branch: string;
}

const dishNames = (dishes: RoutedDish[]) => dishes.map((d) => d.item_name || d.item).join(', ');

/** Which dishes a kitchen gets: the ones sent to it by name, and how many come from its item groups. */
const KitchenDishes: React.FC<{ routed?: KitchenOverview['units'][string] }> = ({ routed }) => {
  if (!routed || (routed.station.length === 0 && routed.group.length === 0)) return <span className="text-gray-500">—</span>;
  return (
    <div className="space-y-1">
      {routed.station.length > 0 && (
        <p><span className="font-medium text-gray-700">Sent here by name:</span> {dishNames(routed.station)}</p>
      )}
      {routed.group.length > 0 && (
        <p title={dishNames(routed.group)}>
          <span className="font-medium text-gray-700">By item group:</span>{' '}
          {routed.group.length <= 4 ? dishNames(routed.group) : `${routed.group.length} dishes`}
        </p>
      )}
    </div>
  );
};

export const KitchenTable: React.FC<{
  units: ProductionUnitRecord[];
  overview?: KitchenOverview | null;
  isMultiBranch: boolean;
  onEdit: (unit: ProductionUnitRecord) => void;
  onToggle: (unit: ProductionUnitRecord, on: boolean) => void;
}> = ({ units, overview, isMultiBranch, onEdit, onToggle }) => (
  <AdminTable headers={[{ label: 'Kitchen & printer' }, { label: 'Branch', hidden: !isMultiBranch }, { label: 'Item Groups' }, { label: 'Dishes' }, { label: 'Kitchen is' }, { label: 'Actions', right: true }]}>
    {units.map((unit) => {
      let itemGroupsStr = '';
      if (Array.isArray(unit.item_groups)) {
        itemGroupsStr = unit.item_groups.map((group) => group.item_group).join(', ');
      } else if (typeof unit.item_groups === 'string') {
        itemGroupsStr = unit.item_groups;
      }
      return (
        <tr key={unit.name} className="transition-colors hover:bg-gray-50/50">
          <td className="px-5 py-3.5 font-semibold text-gray-900" data-label="Kitchen & printer">{unit.production || unit.production_unit_name || unit.name}</td>
          {isMultiBranch && <td className="px-5 py-3.5" data-label="Branch">{unit.branch || 'Main'}</td>}
          <td className="px-5 py-3.5" data-label="Item Groups">{itemGroupsStr || <span className="text-gray-500">None</span>}</td>
          <td className="px-5 py-3.5 text-sm text-gray-700" data-label="Dishes"><KitchenDishes routed={overview?.units[unit.name]} /></td>
          <td className="px-5 py-3.5" data-label="Kitchen is">
            <label className="inline-flex min-h-11 items-center gap-2">
              <Switch
                checked={!unit.disable}
                onCheckedChange={(on) => onToggle(unit, on)}
                aria-label={`Kitchen ${unit.production || unit.name} is ${unit.disable ? 'off' : 'on'}`}
              />
              <span className={unit.disable ? 'text-gray-500' : 'font-medium text-green-700'}>{unit.disable ? 'Off' : 'On'}</span>
            </label>
          </td>
          <td className="px-5 py-3.5 text-right" data-label="Actions">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(unit)}
              className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              title="Edit Kitchen & printer"
              aria-label={`Edit ${unit.production || unit.production_unit_name || unit.name}`}
            >
              <Edit2 className="w-4 h-4" />
            </Button>
          </td>
        </tr>
      );
    })}
  </AdminTable>
);

/** Yellow notice: dishes that need the kitchen but reach no kitchen. */
export const LostDishesNotice: React.FC<{ lost: LostDish[]; onFix: () => void }> = ({ lost, onFix }) => {
  const names = lost.map((d) => d.item_name || d.item);
  const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
  return (
    <div role="status" className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold text-amber-900">
            {lost.length} {lost.length === 1 ? 'dish needs' : 'dishes need'} the kitchen but {lost.length === 1 ? 'goes' : 'go'} nowhere
          </p>
          <p className="text-sm text-amber-900">{shown}. Orders with {lost.length === 1 ? 'it' : 'them'} are saved, but no kitchen gets the ticket.</p>
        </div>
      </div>
      <Button type="button" onClick={onFix} className="shrink-0">Fix these dishes</Button>
    </div>
  );
};

interface FixRowProps {
  itemGroup: string;
  dishes: LostDish[];
  kitchens: { value: string; label: string }[];
  busy: boolean;
  onMapGroup: (unit: string) => void;
  onSendDishes: (unit: string) => void;
}

/** One item group with dishes that go nowhere: pick a kitchen, then send the whole group or only these dishes. */
export const FixGroupRow: React.FC<FixRowProps> = ({ itemGroup, dishes, kitchens, busy, onMapGroup, onSendDishes }) => {
  const [unit, setUnit] = React.useState(kitchens.length === 1 ? kitchens[0].value : '');
  const id = `fix-${itemGroup.replace(/\W+/g, '-')}`;
  return (
    <div className="space-y-3 rounded-xl border border-gray-200 p-4">
      <div>
        <p className="font-semibold text-gray-900">{dishNames(dishes)}</p>
        <p className="text-sm text-gray-600">Item group: {itemGroup || 'none'}</p>
      </div>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-gray-700">Send to kitchen</label>
        <SearchableSelect id={id} strict value={unit} options={kitchens} placeholder="Choose a kitchen…" onChange={(_, v) => setUnit(v)} />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="outline" disabled={!unit || busy} onClick={() => onSendDishes(unit)} className="flex-1">
          Only {dishes.length === 1 ? 'this dish' : 'these dishes'}
        </Button>
        <Button type="button" disabled={!unit || busy || !itemGroup} onClick={() => onMapGroup(unit)} className="flex-1">
          Everything in {itemGroup || 'this group'}
        </Button>
      </div>
    </div>
  );
};

interface KitchenFormProps {
  values: KitchenFormValues;
  onChange: (values: KitchenFormValues) => void;
  rows: ItemGroupRow[];
  onRowsChange: (rows: ItemGroupRow[]) => void;
  itemGroupOptions: { name: string; item_group_name?: string }[];
  branches: { name: string }[];
  isMultiBranch: boolean;
  editing: boolean;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const KitchenForm: React.FC<KitchenFormProps> = ({ values, onChange, rows, onRowsChange, itemGroupOptions, branches, isMultiBranch, editing, saving, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-5 text-sm">
    <div>
      <label htmlFor="production-unit-name" className="block font-semibold text-gray-700 mb-1.5">
        Kitchen name <span className="text-red-500">*</span>
      </label>
      <Input
        id="production-unit-name"
        value={values.production_unit_name}
        onChange={(e) => onChange({ ...values, production_unit_name: e.target.value })}
        required
        placeholder="e.g. Main Kitchen, Bar"
      />
    </div>

    {isMultiBranch && <div>
      <label htmlFor="branch" className="block font-semibold text-gray-700 mb-1.5">
        Branch <span className="text-red-500">*</span>
      </label>
      <SearchableSelect
        id="branch"
        value={values.branch}
        onChange={(_, val) => onChange({ ...values, branch: val })}
        options={branches.map(b => ({ value: b.name, label: b.name }))}
        placeholder="Select branch…"
      />
    </div>}

    {/* Item Groups Section */}
    <div className="space-y-3 pt-2" role="group" aria-labelledby="item-groups-label">
      <div className="flex items-center justify-between">
        <p id="item-groups-label" className="block font-semibold text-gray-700 text-sm">
          Item Groups <span className="text-red-500">*</span>
        </p>
      </div>

      <div className="space-y-3">
        {rows.map((row, index) => {
          const filteredOptions = itemGroupOptions
            .filter(ig => {
              const igName = ig.name;
              return (
                row.item_group === igName ||
                !rows.some((r, rIdx) => rIdx !== index && r.item_group === igName)
              );
            })
            .map(ig => ({
              value: ig.name,
              label: ig.item_group_name || ig.name,
            }));

          return (
            <div key={row.id} className="flex items-center gap-3 relative" style={{ zIndex: 50 - index }}>
              <div className="flex-1">
                <SearchableSelect
                  id={`item-group-${index}`}
                  value={row.item_group}
                  options={filteredOptions}
                  placeholder="Select item group…"
                  onChange={(_, value) => {
                    const isDup = rows.some((r, rIdx) => r.item_group === value && rIdx !== index);
                    if (isDup) {
                      showToast.error('This Item Group is already selected');
                      return;
                    }
                    const updatedRows = [...rows];
                    updatedRows[index] = { ...updatedRows[index], item_group: value };
                    onRowsChange(updatedRows);
                  }}
                />
              </div>

              {rows.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    onRowsChange(rows.filter((_, idx) => idx !== index));
                  }}
                  className="h-11 w-11 shrink-0 p-0 text-red-600 hover:bg-red-50 hover:text-red-700"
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
        onClick={() => {
          onRowsChange([...rows, createEmptyItemGroupRow()]);
        }}
        className="w-full py-2 border-dashed border-primary text-primary hover:bg-primary/5 flex items-center justify-center gap-1.5 text-xs font-semibold mt-2"
      >
        <Plus className="w-4 h-4" />
        <span>Add Item Group</span>
      </Button>
    </div>

    <div className="pt-6 flex justify-end gap-3 border-t mt-6 border-gray-100">
      <Button
        type="button"
        variant="outline"
        onClick={onCancel}
        disabled={saving}
        className="font-semibold"
      >
        Cancel
      </Button>
      <Button
        type="submit"
        disabled={saving}
        className="bg-primary hover:bg-primary/90 text-white font-semibold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <span>{editing ? 'Save Changes' : 'Save Unit'}</span>
      </Button>
    </div>
  </form>
);
