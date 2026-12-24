import { Grid, LayoutTemplate, List, Plus } from 'lucide-react';
import { Button } from '@trevo/ui';

export type TableViewMode = 'grid' | 'list' | 'layout';

interface Props {
  viewMode: TableViewMode;
  onViewMode: (mode: TableViewMode) => void;
  onAdd: () => void;
}

/** List / grid switch, the floor layout button and Add table. */
export const TableViewControls: React.FC<Props> = ({ viewMode, onViewMode, onAdd }) => (
  <div className="flex w-full items-center gap-2 md:w-auto md:gap-3">
    <div className="flex shrink-0 rounded-lg bg-gray-100 p-1" role="group" aria-label="Table view">
      {([['list', List, 'List view'], ['grid', Grid, 'Grid view']] as const).map(([mode, Icon, label]) => (
        <Button
          key={mode}
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-pressed={viewMode === mode}
          onClick={() => onViewMode(mode)}
          className={`rounded-md ${viewMode === mode ? 'bg-white text-gray-900 shadow-sm hover:bg-white' : 'text-gray-500 hover:text-gray-900'}`}
        >
          <Icon className="w-4 h-4" />
        </Button>
      ))}
    </div>
    <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-none md:gap-3">
      <Button
        variant="outline"
        onClick={() => onViewMode('layout')}
        className={`min-h-11 flex-1 border-gray-300 text-gray-700 font-semibold flex items-center justify-center gap-1.5 md:flex-none ${viewMode === 'layout' ? 'bg-primary/10 border-primary/30 text-primary' : ''}`}
      >
        <LayoutTemplate className="w-4 h-4 shrink-0" />
        <span className="truncate">Floor layout</span>
      </Button>
      <Button
        onClick={onAdd}
        className="min-h-11 flex-1 gap-1.5 md:flex-none"
      >
        <Plus className="w-4 h-4 shrink-0" />
        <span className="truncate">Add table</span>
      </Button>
    </div>
  </div>
);
