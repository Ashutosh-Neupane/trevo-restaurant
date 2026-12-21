import React from 'react';
import { Building2, CalendarClock, Map, UtensilsCrossed, X } from 'lucide-react';
import { Button, Input, showToast } from '@trevo/ui';
import { parseFrappeError } from '@trevo/core';
import { giveOwnNumbers } from '../../services/branches';
import { Switch } from '../ui/switch';
import { SearchableSelect } from '../common/SearchableSelect';
import type { BranchData, BranchForm, RestaurantData, RestaurantForm, TaxOfficeForm } from './branchTypes';

export interface BranchSectionProps {
  selectedBranch: BranchData;
  branchForm: BranchForm;
  setBranchForm: React.Dispatch<React.SetStateAction<BranchForm>>;
  restaurantForm: RestaurantForm;
  setRestaurantForm: React.Dispatch<React.SetStateAction<RestaurantForm>>;
  restaurantData: RestaurantData | null;
  menus: { name: string; menu_name?: string }[];
  rooms: { name: string; room_name?: string }[];
  isEditMode: boolean;
  getRowKey: (row: object) => string | number;
}

export const BranchInfoSection: React.FC<Pick<BranchSectionProps, 'branchForm' | 'setBranchForm' | 'isEditMode'>> = ({ branchForm, setBranchForm, isEditMode }) => (
  <div>
    <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100 mb-4">
      <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <Building2 className="w-4 h-4" />
      </div>
      <h3 className="text-[13px] font-bold text-gray-700 uppercase tracking-wider">
        Branch Info
      </h3>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="space-y-2">
        <label htmlFor="branch-name" className="text-sm font-medium text-gray-700">Branch Name</label>
        <Input
          id="branch-name"
          value={branchForm.branch_name || ''}
          onChange={(e) => setBranchForm(p => ({ ...p, branch_name: e.target.value }))}
          disabled={!isEditMode}
          className="rounded-lg"
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="branch-address" className="text-sm font-medium text-gray-700">Address</label>
        <Input
          id="branch-address"
          value={branchForm.address || ''}
          onChange={(e) => setBranchForm(p => ({ ...p, address: e.target.value }))}
          disabled={!isEditMode}
          className="rounded-lg"
        />
      </div>
    </div>
  </div>
);

export const RestaurantInfoSection: React.FC<Pick<BranchSectionProps, 'restaurantForm' | 'setRestaurantForm' | 'restaurantData' | 'isEditMode'> & { onNumbersFixed: () => void }> = ({ restaurantForm, setRestaurantForm, restaurantData, isEditMode, onNumbersFixed }) => {
  const [fixing, setFixing] = React.useState(false);
  const fixNumbers = async () => {
    setFixing(true);
    try {
      await giveOwnNumbers();
      showToast.success('Every branch now has its own numbers');
      onNumbersFixed();
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Could not give the branches their own numbers'));
    } finally {
      setFixing(false);
    }
  };
  const setTaxOffice = (change: Partial<TaxOfficeForm>) =>
    setRestaurantForm((p) => (p.tax_office ? { ...p, tax_office: { ...p.tax_office, ...change } } : p));
  return (
  <div>
    <h3 className="text-[13px] font-bold text-gray-700 uppercase tracking-wider mb-4 pb-2 border-b border-gray-100">
      Restaurant Info
    </h3>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="space-y-2">
        <label htmlFor="invoice-series-prefix" className="text-sm font-medium text-gray-700">Invoice Series Prefix <span className="text-red-500">*</span></label>
        <Input
          id="invoice-series-prefix"
          value={restaurantForm.invoice_series_prefix || ''}
          onChange={(e) => setRestaurantForm(p => ({ ...p, invoice_series_prefix: e.target.value }))}
          className="rounded-lg"
          disabled={!isEditMode || !restaurantData}
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="aggregator-series-prefix" className="text-sm font-medium text-gray-700">Aggregator Series Prefix</label>
        <Input
          id="aggregator-series-prefix"
          value={restaurantForm.aggregator_series_prefix || ''}
          onChange={(e) => setRestaurantForm(p => ({ ...p, aggregator_series_prefix: e.target.value }))}
          className="rounded-lg"
          disabled={!isEditMode || !restaurantData}
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="kot-prefix" className="text-sm font-medium text-gray-700">Kitchen Ticket Prefix</label>
        <Input
          id="kot-prefix"
          value={restaurantForm.kot_prefix || ''}
          onChange={(e) => setRestaurantForm(p => ({ ...p, kot_prefix: e.target.value }))}
          className="rounded-lg"
          placeholder="e.g. CL-KOT-"
          disabled={!isEditMode || !restaurantData}
        />
        <p className="text-xs text-gray-500">Each branch counts its own kitchen tickets, bills and delivery-app orders. Use a different prefix for every branch.</p>
        {restaurantForm.series_shared && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
            <p>Another branch uses the same kitchen-ticket or delivery-app prefix, so their numbers mix.</p>
            <Button type="button" size="sm" variant="outline" onClick={fixNumbers} disabled={fixing}>
              {fixing ? 'Working...' : 'Give every branch its own numbers'}
            </Button>
            <p className="text-amber-800">The oldest branch keeps its numbers. Nothing is renumbered; only new tickets and orders change. Unsaved changes on this page are lost.</p>
          </div>
        )}
      </div>
      <div className="flex items-start gap-2 md:mt-7">
        <Switch
          id="own-tax-series"
          checked={!!restaurantForm.own_tax_series}
          onCheckedChange={(checked) => setRestaurantForm(p => ({ ...p, own_tax_series: checked ? 1 : 0 }))}
          disabled={!isEditMode || !restaurantData}
        />
        <label htmlFor="own-tax-series" className="text-sm text-gray-700">
          This branch has its own tax-invoice numbers
          <span className="block text-xs text-gray-500">The tax invoices made when the day is closed (the ones sent to the tax office) use this branch&apos;s bill prefix, so its book of numbers has no gaps.</span>
        </label>
      </div>
      <div className="space-y-2">
        <label htmlFor="restaurant-tax-id" className="text-sm font-medium text-gray-700">PAN (tax ID)</label>
        <Input
          id="restaurant-tax-id"
          value={restaurantForm.tax_id || ''}
          onChange={(e) => setRestaurantForm(p => ({ ...p, tax_id: e.target.value }))}
          className="rounded-lg"
          disabled={!isEditMode || !restaurantData}
        />
      </div>
      {restaurantForm.tax_office && (
        <div className="md:col-span-2 rounded-lg border border-gray-200 p-4 space-y-4">
          <div>
            <p className="text-sm font-semibold text-gray-700">Tax office (IRD)</p>
            <p className="text-xs text-gray-500">
              Your PAN above is also the seller PAN sent to the tax office. With no PAN, nothing is sent, and that is fine until you register.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="tax-office-env" className="text-sm font-medium text-gray-700">Environment</label>
              <SearchableSelect
                id="tax-office-env"
                value={restaurantForm.tax_office.environment}
                onChange={(_, val) => setTaxOffice({ environment: val })}
                options={[{ value: '', label: 'Not chosen' }, { value: 'Test', label: 'Test' }, { value: 'Live', label: 'Live' }]}
                disabled={!isEditMode || !restaurantData}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="tax-office-user" className="text-sm font-medium text-gray-700">Tax-office user name</label>
              <Input
                id="tax-office-user"
                value={restaurantForm.tax_office.user_name}
                onChange={(e) => setTaxOffice({ user_name: e.target.value })}
                className="rounded-lg"
                disabled={!isEditMode || !restaurantData}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="tax-office-password" className="text-sm font-medium text-gray-700">Tax-office password</label>
              <Input
                id="tax-office-password"
                type="password"
                autoComplete="new-password"
                value={restaurantForm.tax_office.password}
                onChange={(e) => setTaxOffice({ password: e.target.value })}
                placeholder={restaurantForm.tax_office.has_password ? 'Saved. Type only to change it' : ''}
                className="rounded-lg"
                disabled={!isEditMode || !restaurantData}
              />
            </div>
            <div className="flex items-center gap-2 md:mt-7">
              <Switch
                id="tax-office-auto"
                checked={!!restaurantForm.tax_office.auto_sync}
                onCheckedChange={(checked) => setTaxOffice({ auto_sync: checked ? 1 : 0 })}
                disabled={!isEditMode || !restaurantData}
              />
              <label htmlFor="tax-office-auto" className="text-sm text-gray-700">Send every bill to the tax office as it is made</label>
            </div>
          </div>
        </div>
      )}
      <div className="space-y-2">
        <label htmlFor="default-tax-template" className="text-sm font-medium text-gray-700">Default Tax Template</label>
        <Input
          id="default-tax-template"
          value={restaurantForm.default_tax_template || ''}
          onChange={(e) => setRestaurantForm(p => ({ ...p, default_tax_template: e.target.value }))}
          className="rounded-lg"
          disabled={!isEditMode || !restaurantData}
          placeholder="e.g. GST 5% - Restaurant"
        />
      </div>
    </div>
  </div>
  );
};

export const MenuSection: React.FC<Pick<BranchSectionProps, 'restaurantForm' | 'setRestaurantForm' | 'restaurantData' | 'menus' | 'rooms' | 'isEditMode' | 'getRowKey'>> = ({ restaurantForm, setRestaurantForm, restaurantData, menus, rooms, isEditMode, getRowKey }) => (
  <div>
    <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100 mb-4">
      <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <UtensilsCrossed className="w-4 h-4" />
      </div>
      <h3 className="text-[13px] font-bold text-gray-700 uppercase tracking-wider">
        Menu
      </h3>
    </div>
    {restaurantData ? (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor="active_menu" className="text-sm font-medium text-gray-700">Default Menu (Active Menu)</label>
            <SearchableSelect
              id="active_menu"
              value={restaurantForm.active_menu || ''}
              onChange={(_, val) => setRestaurantForm(p => ({ ...p, active_menu: val }))}
              options={[
                { value: '', label: 'None' },
                ...menus.map((m) => ({ value: m.name, label: m.menu_name || m.name }))
              ]}
              disabled={!isEditMode}
              placeholder="None"
            />
          </div>
          <div className="flex items-center gap-2 pt-6">
            <Switch
              id="room_wise_menu"
              checked={!!restaurantForm.room_wise_menu}
              onCheckedChange={(checked) => {
                setRestaurantForm((previous) => ({
                  ...previous,
                  room_wise_menu: checked ? 1 : 0,
                  menu_for_room: checked && previous.menu_for_room.length === 0
                    ? [{ room: '', menu: '' }]
                    : previous.menu_for_room,
                }));
              }}
              disabled={!isEditMode}
            />
            <label htmlFor="room_wise_menu" className="text-sm font-medium text-gray-700 cursor-pointer">
              Room Wise Menu
            </label>
          </div>
        </div>
        {!!restaurantForm.room_wise_menu && (
          <div className="mt-3 rounded-lg border border-gray-200 overflow-hidden">
            <table className="w-full text-xs text-gray-600">
              <thead className="bg-gray-50 border-b border-gray-100 font-semibold">
                <tr>
                  <th className="px-4 py-2 text-left">Room</th>
                  <th className="px-4 py-2 text-left">Menu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {restaurantForm.menu_for_room.map((row, idx) => (
                  <tr key={getRowKey(row)}>
                    <td className="px-4 py-2">
                      <SearchableSelect
                        id={`room_${idx}`}
                        value={row.room || row.trevo_room || ''}
                        onChange={(_, val) => {
                          const newRows = [...restaurantForm.menu_for_room];
                          newRows[idx].room = val;
                          newRows[idx].trevo_room = val;
                          setRestaurantForm({ ...restaurantForm, menu_for_room: newRows });
                        }}
                        options={[
                          { value: '', label: 'Select Room' },
                          ...rooms.map(r => ({ value: r.name, label: r.room_name || r.name }))
                        ]}
                        disabled={!isEditMode}
                        placeholder="Select Room"
                      />
                    </td>
                    <td className="px-4 py-2 flex items-center gap-2">
                      <div className="flex-1">
                        <SearchableSelect
                          id={`menu_${idx}`}
                          value={row.menu || row.trevo_menu || ''}
                          onChange={(_, val) => {
                            const newRows = [...restaurantForm.menu_for_room];
                            newRows[idx].menu = val;
                            newRows[idx].trevo_menu = val;
                            setRestaurantForm({ ...restaurantForm, menu_for_room: newRows });
                          }}
                          options={[
                            { value: '', label: 'Select Menu' },
                            ...menus.map(m => ({ value: m.name, label: m.menu_name || m.name }))
                          ]}
                          disabled={!isEditMode}
                          placeholder="Select Menu"
                        />
                      </div>
                      {isEditMode && (
                        <Button type="button" variant="ghost" size="icon" aria-label="Remove row" className="-m-2 shrink-0 text-gray-400 hover:text-red-500" onClick={() => {
                          const newRows = restaurantForm.menu_for_room.filter((_, i) => i !== idx);
                          setRestaurantForm({ ...restaurantForm, menu_for_room: newRows });
                        }}><X className="w-4 h-4" /></Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {isEditMode && (
              <div className="p-2 border-t border-gray-100 bg-gray-50">
                <Button type="button" variant="ghost" size="sm" className="text-primary h-7 text-xs" onClick={() => {
                  setRestaurantForm({ ...restaurantForm, menu_for_room: [...(restaurantForm.menu_for_room || []), { room: '', menu: '' }] });
                }}>+ Add Row</Button>
              </div>
            )}
          </div>
        )}
      </div>
    ) : (
      <p className="text-sm text-gray-400">No restaurant linked to this branch.</p>
    )}
  </div>
);

export const RoomSection: React.FC<Pick<BranchSectionProps, 'restaurantForm' | 'setRestaurantForm' | 'restaurantData' | 'rooms' | 'isEditMode'>> = ({ restaurantForm, setRestaurantForm, restaurantData, rooms, isEditMode }) => (
  <div>
    <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100 mb-4">
      <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <Map className="w-4 h-4" />
      </div>
      <h3 className="text-[13px] font-bold text-gray-700 uppercase tracking-wider">
        Room
      </h3>
    </div>
    {restaurantData ? (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor="default_room" className="text-sm font-medium text-gray-700">Default Room</label>
          <SearchableSelect
            id="default_room"
            value={restaurantForm.default_room || ''}
            onChange={(_, val) => setRestaurantForm(p => ({ ...p, default_room: val }))}
            options={[
              { value: '', label: 'None' },
              ...rooms.map((r) => ({ value: r.name, label: r.room_name || r.name }))
            ]}
            disabled={!isEditMode}
            placeholder="None"
          />
        </div>
        <div className="flex items-center gap-2 pt-6">
          <Switch
            id="order_type_wise_menu"
            checked={!!restaurantForm.order_type_wise_menu}
            onCheckedChange={(checked) => {
              setRestaurantForm((previous) => ({
                ...previous,
                order_type_wise_menu: checked ? 1 : 0,
                order_type_menu: checked && previous.order_type_menu.length === 0
                  ? [{ order_type: '', menu: '' }]
                  : previous.order_type_menu,
              }));
            }}
            disabled={!isEditMode}
          />
          <label htmlFor="order_type_wise_menu" className="text-sm font-medium text-gray-700 cursor-pointer">
            Order Type Wise Menu
          </label>
        </div>
      </div>
    ) : (
      <p className="text-sm text-gray-400">No restaurant linked to this branch.</p>
    )}
  </div>
);

export const OrderTypeMenuSection: React.FC<Pick<BranchSectionProps, 'restaurantForm' | 'setRestaurantForm' | 'restaurantData' | 'menus' | 'isEditMode' | 'getRowKey'>> = ({ restaurantForm, setRestaurantForm, restaurantData, menus, isEditMode, getRowKey }) => (
  <div>
    {restaurantData ? (
      <div className="space-y-4">
        {!!restaurantForm.order_type_wise_menu && (
          <div className="mt-3 rounded-lg border border-gray-200 overflow-hidden">
            <table className="w-full text-xs text-gray-600">
              <thead className="bg-gray-50 border-b border-gray-100 font-semibold">
                <tr>
                  <th className="px-4 py-2 text-left">Order Type</th>
                  <th className="px-4 py-2 text-left">Menu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {restaurantForm.order_type_menu.map((row, idx) => (
                  <tr key={getRowKey(row)}>
                    <td className="px-4 py-2">
                      <Input disabled={!isEditMode} className="w-full text-xs" placeholder="e.g. Dine In" value={row.order_type || ''} onChange={e => {
                        const newRows = [...restaurantForm.order_type_menu];
                        newRows[idx].order_type = e.target.value;
                        setRestaurantForm({ ...restaurantForm, order_type_menu: newRows });
                      }} />
                    </td>
                    <td className="px-4 py-2 flex items-center gap-2">
                      <div className="flex-1">
                        <SearchableSelect
                          id={`order_type_menu_${idx}`}
                          value={row.menu || row.trevo_menu || ''}
                          onChange={(_, val) => {
                            const newRows = [...restaurantForm.order_type_menu];
                            newRows[idx].menu = val;
                            newRows[idx].trevo_menu = val;
                            setRestaurantForm({ ...restaurantForm, order_type_menu: newRows });
                          }}
                          options={[
                            { value: '', label: 'Select Menu' },
                            ...menus.map(m => ({ value: m.name, label: m.menu_name || m.name }))
                          ]}
                          disabled={!isEditMode}
                          placeholder="Select Menu"
                        />
                      </div>
                      {isEditMode && (
                        <Button type="button" variant="ghost" size="icon" aria-label="Remove row" className="-m-2 shrink-0 text-gray-400 hover:text-red-500" onClick={() => {
                          const newRows = restaurantForm.order_type_menu.filter((_, i) => i !== idx);
                          setRestaurantForm({ ...restaurantForm, order_type_menu: newRows });
                        }}><X className="w-4 h-4" /></Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {isEditMode && (
              <div className="p-2 border-t border-gray-100 bg-gray-50">
                <Button type="button" variant="ghost" size="sm" className="text-primary h-7 text-xs" onClick={() => {
                  setRestaurantForm({ ...restaurantForm, order_type_menu: [...(restaurantForm.order_type_menu || []), { order_type: '', menu: '' }] });
                }}>+ Add Row</Button>
              </div>
            )}
          </div>
        )}
      </div>
    ) : (
      <p className="text-sm text-gray-400">No restaurant linked to this branch.</p>
    )}
  </div>
);

export const ReservationSection: React.FC<Pick<BranchSectionProps, 'branchForm' | 'setBranchForm' | 'isEditMode'>> = ({ branchForm, setBranchForm, isEditMode }) => (
  <div>
    <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100 mb-4">
      <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <CalendarClock className="w-4 h-4" />
      </div>
      <h3 className="text-[13px] font-bold text-gray-700 uppercase tracking-wider">
        Reservation Settings
      </h3>
    </div>

    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Switch
          id="custom_enable_reservation"
          checked={!!branchForm.custom_enable_reservation}
          onCheckedChange={(checked) =>
            setBranchForm((p) => ({ ...p, custom_enable_reservation: checked ? 1 : 0 }))
          }
          disabled={!isEditMode}
        />
        <label
          htmlFor="custom_enable_reservation"
          className="text-sm font-medium text-gray-700 cursor-pointer"
        >
          Enable Reservation
        </label>
      </div>

      {!!branchForm.custom_enable_reservation && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="pre-reservation-time" className="text-sm font-medium text-gray-700">Pre-Reservation Time (mins)</label>
            <p className="text-sm text-gray-600">
              Keep the table free for the reservation this many minutes before the booking time.
            </p>
            <Input
              id="pre-reservation-time"
              type="number"
              value={branchForm.custom_buffer_time ?? ''}
              onChange={(e) =>
                setBranchForm((p) => ({ ...p, custom_buffer_time: e.target.value }))
              }
              disabled={!isEditMode}
              className="rounded-lg"
              placeholder="30"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="reservation-grace-period" className="text-sm font-medium text-gray-700">Grace Period (Minutes)</label>
            <p className="text-sm text-gray-600">
              Allow the customer this many extra minutes to arrive after the booking time.
            </p>
            <Input
              id="reservation-grace-period"
              type="number"
              value={branchForm.custom_grace_period ?? ''}
              onChange={(e) =>
                setBranchForm((p) => ({ ...p, custom_grace_period: e.target.value }))
              }
              disabled={!isEditMode}
              className="rounded-lg"
              placeholder="15"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="average-table-time-last-day" className="text-sm font-medium text-gray-700">
              Average Table Time - Last Day (Minutes)
            </label>
            <Input
              id="average-table-time-last-day"
              value={branchForm.custom_avg_table_time_last_day ?? ''}
              readOnly
              disabled
              className="rounded-lg bg-gray-50 text-gray-700 cursor-not-allowed"
              placeholder="0.00"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="average-table-time-last-week" className="text-sm font-medium text-gray-700">
              Average Table Time - Last Week (Minutes)
            </label>
            <Input
              id="average-table-time-last-week"
              value={branchForm.custom_avg_table_time_last_week ?? ''}
              readOnly
              disabled
              className="rounded-lg bg-gray-50 text-gray-700 cursor-not-allowed"
              placeholder="0.00"
            />
          </div>
        </div>
      )}
    </div>
  </div>
);
