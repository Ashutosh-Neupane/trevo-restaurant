import React from 'react';
import { Edit2, Square, Users } from 'lucide-react';
import { Badge, Button, Card, Input } from '@trevo/ui';
import { SearchableSelect } from '../common/SearchableSelect';
import { Switch } from '../ui/switch';

export interface TrevoTableRecord {
  name: string;
  table_name?: string;
  no_of_seats?: number;
  minimum_seating?: number;
  restaurant?: string;
  restaurant_room?: string;
  branch?: string;
  table_shape?: string;
  is_take_away?: boolean;
  status?: string;
}

export interface TableFormValues {
  table_name: string;
  no_of_seats: string;
  minimum_seating: string;
  branch: string;
  restaurant_room: string;
  table_shape: string;
  is_take_away: boolean;
}

interface ViewProps {
  tables: TrevoTableRecord[];
  isMultiBranch: boolean;
  onEdit: (table: TrevoTableRecord) => void;
}

/** "T1" for "Nepal Street T1": the branch is the group heading already. */
export function shortTableName(t: TrevoTableRecord): string {
  const name = t.table_name || t.name;
  const b = t.branch;
  return b && name.startsWith(`${b} `) && name.length > b.length + 1 ? name.slice(b.length + 1) : name;
}

const shortRoomName = (room: string | undefined, branch: string | undefined) => {
  let r = room || 'Main Hall';
  if (branch && r.startsWith(`${branch} `) && r.length > branch.length + 1) r = r.slice(branch.length + 1);
  if (branch && r.endsWith(` - ${branch}`)) r = r.slice(0, -(branch.length + 3));
  return r;
};

/** Tables grouped by branch, each group in natural order (T2 before T10). */
function byBranch(tables: TrevoTableRecord[]): [string, TrevoTableRecord[]][] {
  const groups = new Map<string, TrevoTableRecord[]>();
  for (const t of tables) {
    const key = t.branch || '';
    groups.set(key, [...(groups.get(key) || []), t]);
  }
  const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return [...groups.entries()]
    .sort(([a], [b]) => natural(a, b))
    .map(([b, list]) => [b, list.sort((x, y) => natural(x.restaurant_room || '', y.restaurant_room || '') || natural(shortTableName(x), shortTableName(y)))]);
}

const StatusBadge = ({ t }: { t: TrevoTableRecord }) => (
  <Badge variant={t.status === 'Occupied' ? 'warning' : 'success'} size="sm">
    {t.status || 'Available'}
  </Badge>
);

/** A heading per branch, shown when the tables of several branches are on screen. */
const Groups: React.FC<{ tables: TrevoTableRecord[]; children: (list: TrevoTableRecord[]) => React.ReactNode }> = ({ tables, children }) => {
  const groups = byBranch(tables);
  if (groups.length === 1) return <>{children(groups[0][1])}</>;
  return (
    <div className="space-y-6">
      {groups.map(([branch, list]) => (
        <section key={branch || '-'} aria-label={branch || 'No branch'}>
          <h2 className="mb-2 flex items-baseline gap-2 px-1 text-base font-semibold text-gray-900">
            {branch || 'No branch'}
            <span className="text-sm font-normal text-gray-500">
              {list.length} {list.length === 1 ? 'table' : 'tables'}
            </span>
          </h2>
          {children(list)}
        </section>
      ))}
    </div>
  );
};

/** Tables as cards: two a row on a phone. */
export const TableGrid: React.FC<ViewProps> = ({ tables, onEdit }) => (
  <Groups tables={tables}>
    {(list) => (
      <div className="enter-list grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {list.map((t) => (
          <Card
            key={t.name}
            role="button"
            tabIndex={0}
            aria-label={`Edit ${t.table_name || t.name}`}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEdit(t); } }}
            onClick={() => onEdit(t)}
            className="group relative flex min-w-0 cursor-pointer flex-col p-3 transition-shadow hover:shadow-md sm:p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="min-w-0 truncate text-lg font-bold tracking-tight text-gray-900 sm:text-xl" title={t.table_name || t.name}>
                {shortTableName(t)}
              </h3>
              <StatusBadge t={t} />
            </div>
            <p className="mt-1 line-clamp-2 break-words text-sm text-gray-500">{shortRoomName(t.restaurant_room, t.branch)}</p>
            <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 pt-2.5 text-sm text-gray-600 sm:pt-3">
              <span className="flex items-center gap-1 whitespace-nowrap">
                <Users className="h-3.5 w-3.5 text-primary" />
                {t.no_of_seats || 4} seats
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap text-gray-500">
                <Square className="h-3 w-3" />
                {t.table_shape || 'Square'}
              </span>
            </div>
            <div aria-hidden="true" className="absolute inset-0 hidden items-center justify-center rounded-xl bg-primary/5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 [@media(hover:hover)]:flex">
              <Edit2 className="h-6 w-6 text-primary" />
            </div>
          </Card>
        ))}
      </div>
    )}
  </Groups>
);

/** Tables as a list on phones and a table on bigger screens. */
export const TableList: React.FC<ViewProps> = ({ tables, onEdit }) => (
  <Groups tables={tables}>
    {(list) => (
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <ul className="enter-list divide-y divide-gray-100 sm:hidden">
          {list.map((t) => (
            <li key={t.name}>
              <button
                type="button"
                onClick={() => onEdit(t)}
                aria-label={`Edit ${t.table_name || t.name}`}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-gray-50"
              >
                <span className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-gray-100 px-2 text-sm font-bold text-gray-900">
                  {shortTableName(t)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium leading-snug text-gray-900">{shortRoomName(t.restaurant_room, t.branch)}</span>
                  <span className="mt-0.5 block text-sm text-gray-500">
                    {t.no_of_seats || 4} seats · {t.table_shape || 'Square'}
                  </span>
                </span>
                <StatusBadge t={t} />
                <Edit2 className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <table className="hidden w-full text-left text-body text-gray-600 sm:table">
          <thead className="border-b border-border bg-gray-50 text-[13px] font-semibold text-gray-600">
            <tr>
              <th className="px-5 py-3">Table</th>
              <th className="px-5 py-3">Room</th>
              <th className="px-5 py-3">Seats</th>
              <th className="px-5 py-3">Shape</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="enter-list divide-y divide-gray-100">
            {list.map((t) => (
              <tr key={t.name} className="transition-colors hover:bg-gray-50/60">
                <td className="px-5 py-3.5 font-semibold text-gray-900" title={t.table_name || t.name}>{shortTableName(t)}</td>
                <td className="px-5 py-3.5">{shortRoomName(t.restaurant_room, t.branch)}</td>
                <td className="px-5 py-3.5 tabular-nums">{t.no_of_seats || 4}</td>
                <td className="px-5 py-3.5">
                  <Badge variant="outline" className="border-gray-200 bg-gray-50 text-xs text-gray-600">
                    {t.table_shape || 'Square'}
                  </Badge>
                </td>
                <td className="px-5 py-3.5"><StatusBadge t={t} /></td>
                <td className="px-5 py-3.5 text-right">
                  <Button variant="ghost" size="sm" onClick={() => onEdit(t)} aria-label={`Edit ${t.table_name || t.name}`} className="h-9 w-9 p-0 text-gray-500 hover:text-primary">
                    <Edit2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Groups>
);

interface TableFormProps {
  values: TableFormValues;
  onChange: (values: TableFormValues) => void;
  branches: { name: string }[];
  rooms: { name: string; room_name?: string }[];
  isMultiBranch: boolean;
  editing: boolean;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const TableForm: React.FC<TableFormProps> = ({ values, onChange, branches, rooms, isMultiBranch, editing, saving, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-5">
    <div className="space-y-4">
      <div>
        <label htmlFor="new-table-name" className="block text-sm font-semibold text-gray-700 mb-1">Table Name</label>
        <Input
          id="new-table-name"
          value={values.table_name}
          onChange={(e) => onChange({ ...values, table_name: e.target.value })}
          required
          className="w-full"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="new-table-seats" className="block text-sm font-semibold text-gray-700 mb-1">Seats Capacity</label>
          <Input
            id="new-table-seats"
            type="number"
            value={values.no_of_seats}
            onChange={(e) => onChange({ ...values, no_of_seats: e.target.value })}
            className="w-full"
          />
        </div>
        <div>
          <label htmlFor="new-table-min-seating" className="block text-sm font-semibold text-gray-700 mb-1">Min. Seating</label>
          <Input
            id="new-table-min-seating"
            type="number"
            value={values.minimum_seating}
            onChange={(e) => onChange({ ...values, minimum_seating: e.target.value })}
            className="w-full"
          />
        </div>
      </div>

      {/* Branch — Select from Branch doctype */}
      {isMultiBranch && <div>
        <label htmlFor="branch" className="block text-sm font-semibold text-gray-700 mb-1">Branch</label>
        <SearchableSelect
          id="branch"
          value={values.branch}
          onChange={(_, value) => onChange({ ...values, branch: value })}
          options={[
            { value: '', label: 'Select Branch' },
            ...branches.map(b => ({ value: b.name, label: b.name }))
          ]}
        />
      </div>}

      {/* Room — Select from Trevo Room docs */}
      <div>
        <label htmlFor="restaurant_room" className="block text-sm font-semibold text-gray-700 mb-1">Room</label>
        <SearchableSelect
          id="restaurant_room"
          value={values.restaurant_room}
          onChange={(_, value) => onChange({ ...values, restaurant_room: value })}
          options={[
            { value: '', label: 'Select Room' },
            ...rooms.map(r => ({ value: r.name, label: r.room_name || r.name }))
          ]}
        />
      </div>

      <div>
        <label htmlFor="table_shape" className="block text-sm font-semibold text-gray-700 mb-1">Table Shape</label>
        <SearchableSelect
          id="table_shape"
          value={values.table_shape}
          onChange={(_, value) => onChange({ ...values, table_shape: value })}
          options={[
            { value: 'Square', label: 'Square' },
            { value: 'Rectangle', label: 'Rectangle' },
            { value: 'Circle', label: 'Circle' },
          ]}
        />
      </div>

      <div className="flex items-center space-x-2 pt-2">
        <Switch
          id="is_take_away"
          checked={values.is_take_away}
          onCheckedChange={(checked) => onChange({ ...values, is_take_away: checked })}
        />
        <label htmlFor="is_take_away" className="text-sm font-medium text-gray-700 cursor-pointer">
          Is Take Away Table
        </label>
      </div>
    </div>

    <div className="pt-6 flex justify-end gap-3 border-t border-gray-100">
      <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" className="bg-primary hover:bg-primary/90 text-white shadow-sm" disabled={saving}>
        {editing ? 'Save Changes' : 'Save Table'}
      </Button>
    </div>
  </form>
);
