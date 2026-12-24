import React from 'react';
import { AdminTable } from '../common/AdminTable';
import { Edit2, Eye } from 'lucide-react';
import { Button } from '@trevo/ui';
import type { BranchData } from './branchTypes';

export const BranchTable: React.FC<{ branches: BranchData[]; onView: (branch: BranchData) => void; onEdit: (branch: BranchData) => void }> = ({ branches, onView, onEdit }) => (
  <AdminTable headers={[{ label: 'Branch' }, { label: 'Default Menu' }, { label: 'Actions', right: true }]}>
    {branches.map((b) => (
      <tr
        key={b.name}
        className="hover:bg-gray-50/50 transition-colors"
      >
        <td className="px-5 py-3.5 font-semibold text-gray-900" data-label="Branch">{b.branch || b.branch_name || b.name}</td>
        <td className="px-5 py-3.5 text-gray-600" data-label="Default Menu">{b.default_menu || <span className="text-gray-500">—</span>}</td>
        <td className="px-5 py-3.5 text-right" data-label="Actions">
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onView(b)}
              className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              title="View Branch"
              aria-label={`View ${b.branch || b.branch_name || b.name}`}
            >
              <Eye className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(b)}
              className="h-11 w-11 p-0 text-gray-500 hover:text-primary md:h-9 md:w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
              title="Edit Branch"
              aria-label={`Edit ${b.branch || b.branch_name || b.name}`}
            >
              <Edit2 className="w-4 h-4" />
            </Button>
          </div>
        </td>
      </tr>
    ))}
  </AdminTable>
);
