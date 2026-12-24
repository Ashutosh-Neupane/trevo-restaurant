import React from 'react';
import { Edit2, Layers } from 'lucide-react';
import { Badge, Button, Input } from '@trevo/ui';
import { SearchableSelect } from '../common/SearchableSelect';
import { Switch } from '../ui/switch';

export interface TrevoRoomRecord {
  name: string;
  room_name?: string;
  room_type?: string;
  branch?: string;
  kot_printing?: number;
  print_format?: string;
  block_takeaway?: number;
}

export interface RoomFormValues {
  room_name: string;
  room_type: string;
  branch: string;
  kot_printing: boolean;
  print_format: string;
  block_takeaway: boolean;
}

/** "Main" for "Cafe Patan Main" or "Main - Cafe Patan": the branch is the group heading already. */
export function shortRoomName(room: TrevoRoomRecord): string {
  let r = room.room_name || room.name;
  const b = room.branch;
  if (b && r.endsWith(` - ${b}`) && r.length > b.length + 3) r = r.slice(0, -(b.length + 3));
  if (b && r.startsWith(`${b} `) && r.length > b.length + 1) r = r.slice(b.length + 1);
  return r;
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Rooms grouped by branch, each group in natural order. */
function byBranch(rooms: TrevoRoomRecord[]): [string, TrevoRoomRecord[]][] {
  const groups = new Map<string, TrevoRoomRecord[]>();
  for (const r of rooms) groups.set(r.branch || '', [...(groups.get(r.branch || '') || []), r]);
  return [...groups.entries()]
    .sort(([a], [b]) => natural(a, b))
    .map(([b, list]) => [b, [...list].sort((x, y) => natural(shortRoomName(x), shortRoomName(y)))]);
}

const RoomTypeBadge = ({ room }: { room: TrevoRoomRecord }) => (
  <Badge variant="outline" className="border-primary/20 bg-primary-50 text-xs text-primary-700">
    <Layers className="w-3 h-3 mr-1" />
    {room.room_type === 'NON-AC' ? 'Non-AC' : (room.room_type || 'General')}
  </Badge>
);

const RoomGroup: React.FC<{ rooms: TrevoRoomRecord[]; onEdit: (room: TrevoRoomRecord) => void }> = ({ rooms, onEdit }) => (
  <div className="bg-card rounded-xl border border-border shadow-xs overflow-hidden">
    <ul className="enter-list divide-y divide-gray-100 sm:hidden">
      {rooms.map((room) => (
        <li key={room.name}>
          <button
            type="button"
            onClick={() => onEdit(room)}
            aria-label={`Edit ${room.name}`}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-gray-50"
          >
            <span className="min-w-0 flex-1">
              <span className="block break-words font-semibold leading-snug text-gray-900">{shortRoomName(room)}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2">
                <RoomTypeBadge room={room} />
              </span>
            </span>
            <Edit2 className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
    <table className="hidden w-full text-left text-body text-gray-600 sm:table">
      <thead className="border-b border-border bg-gray-50 text-[13px] font-semibold text-gray-600">
        <tr>
          <th className="px-5 py-3">Room Name</th>
          <th className="px-5 py-3">Room Type</th>
          <th className="px-5 py-3 text-right">Actions</th>
        </tr>
      </thead>
      <tbody className="enter-list divide-y divide-gray-100">
        {rooms.map((room) => (
          <tr key={room.name} className="transition-colors hover:bg-gray-50/60">
            <td className="px-5 py-3.5 font-semibold text-gray-900" title={room.name}>{shortRoomName(room)}</td>
            <td className="px-5 py-3.5"><RoomTypeBadge room={room} /></td>
            <td className="px-5 py-3.5 text-right">
              <Button variant="ghost" size="sm" onClick={() => onEdit(room)} aria-label={`Edit ${room.name}`} className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
                <Edit2 className="w-4 h-4" />
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Rooms under a heading per branch; a list on phones and a table on bigger screens. */
export const RoomList: React.FC<{ rooms: TrevoRoomRecord[]; isMultiBranch: boolean; onEdit: (room: TrevoRoomRecord) => void }> = ({ rooms, onEdit }) => {
  const groups = byBranch(rooms);
  if (groups.length === 1) return <RoomGroup rooms={groups[0][1]} onEdit={onEdit} />;
  return (
    <div className="space-y-6">
      {groups.map(([branch, list]) => (
        <section key={branch || '-'} aria-label={branch || 'No branch'}>
          <h2 className="mb-2 flex items-baseline gap-2 px-1 text-base font-semibold text-gray-900">
            {branch || 'No branch'}
            <span className="text-sm font-normal text-gray-500">
              {list.length} {list.length === 1 ? 'room' : 'rooms'}
            </span>
          </h2>
          <RoomGroup rooms={list} onEdit={onEdit} />
        </section>
      ))}
    </div>
  );
};

interface RoomFormProps {
  values: RoomFormValues;
  onChange: (values: RoomFormValues) => void;
  branches: { name: string }[];
  isMultiBranch: boolean;
  editing: boolean;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export const RoomForm: React.FC<RoomFormProps> = ({ values, onChange, branches, isMultiBranch, editing, saving, onSubmit, onCancel }) => (
  <form onSubmit={onSubmit} className="space-y-4 text-sm">
    <div>
      <label htmlFor="room_name" className="block font-semibold text-gray-700 mb-1">Room Name</label>
      <Input
        id="room_name"
        value={values.room_name}
        onChange={(e) => onChange({ ...values, room_name: e.target.value })}
        required
      />
    </div>

    <div>
      <label htmlFor="room_type" className="block font-semibold text-gray-700 mb-1">Room Type</label>
      <SearchableSelect
        id="room_type"
        value={values.room_type}
        onChange={(_, value) => onChange({ ...values, room_type: value })}
        options={[
          { value: 'AC', label: 'AC' },
          { value: 'NON-AC', label: 'Non-AC' },
        ]}
      />
    </div>

    {/* Branch field (only when there is more than one branch) */}
    {isMultiBranch && <div>
      <label htmlFor="branch" className="block font-semibold text-gray-700 mb-1">Branch</label>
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

    <div className="pt-4 border-t border-gray-100">
      <h3 className="font-semibold text-gray-900 mb-3">Printer Configuration</h3>
      <div className="space-y-3">
        <div className="flex items-center space-x-2">
          <Switch
            id="kot_printing"
            checked={values.kot_printing}
            onCheckedChange={(checked) => onChange({ ...values, kot_printing: checked })}
          />
          <label htmlFor="kot_printing" className="text-gray-700 cursor-pointer">Enable KOT Printing for this room</label>
        </div>

        {values.kot_printing && (
          <div>
            <label htmlFor="room_print_format" className="block font-medium text-gray-700 mb-1">Print Format</label>
            <Input
              id="room_print_format"
              value={values.print_format}
              onChange={(e) => onChange({ ...values, print_format: e.target.value })}
            />
          </div>
        )}

        <div className="flex items-center space-x-2">
          <Switch
            id="block_takeaway"
            checked={values.block_takeaway}
            onCheckedChange={(checked) => onChange({ ...values, block_takeaway: checked })}
          />
          <label htmlFor="block_takeaway" className="text-gray-700 cursor-pointer">Block Takeaway / Delivery Printing</label>
        </div>
      </div>
    </div>

    <div className="pt-6 flex justify-end gap-2 border-t mt-4 border-gray-100">
      <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" disabled={saving} className="bg-primary hover:bg-primary/90 text-white">
        {editing ? 'Save Changes' : 'Save Room'}
      </Button>
    </div>
  </form>
);
