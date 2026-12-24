import React from 'react';
import { LayoutGrid, Layers, List, Plus, Search } from 'lucide-react';
import { Button, Input, SegmentedControl } from '@trevo/ui';
import { SearchableSelect } from '../common/SearchableSelect';
import type { TrevoMenuRecord } from './menuTypes';

interface MenuToolbarProps {
  menus: TrevoMenuRecord[];
  selectedMenu: string;
  onSelectMenu: (menu: string) => void;
  viewMode: 'grid' | 'list';
  onViewMode: (mode: 'grid' | 'list') => void;
  search: string;
  onSearch: (text: string) => void;
  onCourses: () => void;
  onAddMenu: () => void;
  onAddItem: () => void;
}

/**
 * Menu picker, grid / list switch, search and the add buttons. On a phone the switch sits beside the
 * menu picker (or beside the search when there is one menu), never on a row of its own.
 */
export const MenuToolbar: React.FC<MenuToolbarProps> = ({ menus, selectedMenu, onSelectMenu, viewMode, onViewMode, search, onSearch, onCourses, onAddMenu, onAddItem }) => {
  const viewSwitch = (
    <SegmentedControl
      aria-label="View mode"
      className="shrink-0"
      itemClassName="w-11 px-0"
      value={viewMode}
      onValueChange={onViewMode}
      options={[
        { value: 'grid', label: <><LayoutGrid className="h-4 w-4" /><span className="sr-only">Grid view</span></> },
        { value: 'list', label: <><List className="h-4 w-4" /><span className="sr-only">List view</span></> },
      ]}
    />
  );
  return (
  <div className="flex flex-col md:flex-row md:flex-wrap lg:flex-nowrap md:items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-xs">
    {menus.length > 1 && (
    <div className="flex items-center gap-3 w-full md:w-auto">
      <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
        <SearchableSelect
          id="selected-menu"
          value={selectedMenu}
          options={[
            { value: 'all', label: 'All Menu Items' },
            ...menus.map((m) => ({ value: m.name, label: m.menu_name || m.name }))
          ]}
          placeholder="Select menu…"
          onChange={(_, val) => onSelectMenu(val)}
        />
      </div>
      {viewSwitch}
    </div>
    )}

    <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
      <div className="flex w-full items-center gap-3 md:w-auto">
      <div className="relative min-w-0 flex-1 md:w-56 md:flex-none">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <Input
          type="text"
          placeholder="Search items…"
          aria-label="Search items"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          className="pl-9 bg-gray-50 border-gray-200 w-full"
        />
      </div>
      {menus.length <= 1 && viewSwitch}
      </div>

      <Button
        variant="outline"
        onClick={onCourses}
        className="flex-1 justify-center md:flex-none border-gray-300 text-gray-700 font-semibold flex items-center gap-1.5 whitespace-nowrap"
      >
        <Layers className="w-4 h-4" />
        <span>Courses</span>
      </Button>

      <Button
        variant="outline"
        onClick={onAddMenu}
        className="border-gray-300 text-gray-700 font-semibold hidden md:flex items-center gap-1.5 whitespace-nowrap"
      >
        <Plus className="w-4 h-4" />
        <span>Add Menu</span>
      </Button>

      <Button
        onClick={onAddItem}
        disabled={menus.length === 0}
        className="flex-1 justify-center md:flex-none bg-primary hover:bg-primary/90 text-white font-semibold flex items-center gap-1.5 shadow-xs whitespace-nowrap"
      >
        <Plus className="w-4 h-4" />
        <span>Add Item</span>
      </Button>
    </div>
  </div>
);
};
