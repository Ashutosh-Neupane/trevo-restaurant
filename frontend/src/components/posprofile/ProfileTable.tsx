import React from 'react';
import { AdminTable } from '../common/AdminTable';
import { Edit2, Eye } from 'lucide-react';
import { Badge, Button } from '@trevo/ui';
import type { PosProfileRecord } from './profileTypes';

export const ProfileTable: React.FC<{ profiles: PosProfileRecord[]; onView: (profile: PosProfileRecord) => void; onEdit: (profile: PosProfileRecord) => void }> = ({ profiles, onView, onEdit }) => (
  <AdminTable headers={[{ label: 'Billing counter' }, { label: 'Warehouse' }, { label: 'Price List' }, { label: 'Activation Status' }, { label: 'Actions', right: true }]}>
    {profiles.map((p) => (
      <tr
        key={p.name}
        className="hover:bg-gray-50/50 transition-colors"
      >
        <td className="px-5 py-3.5 font-semibold text-gray-900" data-label="Billing counter">{p.name}</td>
        <td className="px-5 py-3.5 text-gray-600" data-label="Warehouse">{p.warehouse || p.company || <span className="text-gray-500">—</span>}</td>
        <td className="px-5 py-3.5 text-gray-600" data-label="Price List">{p.selling_price_list || 'Standard Selling'}</td>
        <td className="px-5 py-3.5" data-label="Activation Status">
          <Badge variant={!p.disabled ? "success" : "outline"} size="sm">
            {!p.disabled ? 'Active' : 'Inactive'}
          </Badge>
        </td>
        <td className="px-5 py-3.5 text-right" data-label="Actions">
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onView(p)}
              className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              title="View Profile"
              aria-label={`View ${p.name}`}
            >
              <Eye className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(p)}
              className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              title="Edit Profile"
              aria-label={`Edit ${p.name}`}
            >
              <Edit2 className="w-4 h-4" />
            </Button>
          </div>
        </td>
      </tr>
    ))}
  </AdminTable>
);
