import React from 'react';
import { Check, X } from 'lucide-react';
import { cn, Badge, Button, CourseIcon, ItemThumb, ScrollFade, Skeleton } from '@trevo/ui';
import { formatCurrency } from '@trevo/core';
import { CourseIconPicker } from './CourseIconPicker';

export interface MenuItemRecord {
  name?: string;
  item: string;
  item_name: string;
  course?: string;
  rate?: number;
  image?: string;
  special_dish?: number;
  disabled?: number;
  custom_variant_of?: string | null;
  /** How many variants the dish has (set by foldVariants). */
  variant_count?: number;
}

export interface CourseInfo {
  name: string;
  icon?: string | null;
}

interface ViewProps {
  items: MenuItemRecord[];
  courses: CourseInfo[];
  imageOf: (item: MenuItemRecord) => string | undefined;
  onEdit: (item: MenuItemRecord) => void;
}

const VariantBadge: React.FC<{ count?: number }> = ({ count }) =>
  count ? <span className="ml-1.5 rounded-full bg-primary-50 px-1.5 py-0.5 text-xs font-medium text-primary-700">{count} variants</span> : null;

/** One tap on a course shows only its dishes; the number is how many dishes it has. */
export const CourseChips: React.FC<{ items: MenuItemRecord[]; categories: string[]; value: string; onChange: (course: string) => void }> = ({
  items,
  categories,
  value,
  onChange,
}) => {
  if (categories.length === 0) return null;
  return (
    <ScrollFade role="group" aria-label="Filter by course" className="gap-2 px-1 py-1">
      {['all', ...categories].map((c) => {
        const n = c === 'all' ? items.length : items.filter((i) => i.course === c).length;
        if (c !== 'all' && n === 0 && value !== c) return null;
        const active = value === c;
        return (
          <Button
            key={c}
            type="button"
            variant={active ? 'default' : 'outline'}
            size="sm"
            aria-pressed={active}
            onClick={() => onChange(c)}
            className="shrink-0 rounded-full px-4"
          >
            {c === 'all' ? 'All' : c} <span className={active ? 'ms-1.5 opacity-80' : 'ms-1.5 text-gray-500'}>{n}</span>
          </Button>
        );
      })}
    </ScrollFade>
  );
};

/** Loading placeholder shaped like the photo cards, so the page does not jump when they arrive. */
export const MenuGridSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
    {Array.from({ length: 10 }, (_, i) => (
      <div key={i} className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs">
        <Skeleton className="aspect-[4/3] w-full rounded-none" />
        <div className="space-y-2 p-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-4 w-1/4" />
        </div>
      </div>
    ))}
  </div>
);

/** Photo cards. The whole card opens the dish. */
export const MenuItemGrid: React.FC<ViewProps> = ({ items, courses, imageOf, onEdit }) => (
  <div className="enter-list grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
    {items.map((item) => (
      <Button
        key={item.item}
        type="button"
        variant="plain"
        size="auto"
        onClick={() => onEdit(item)}
        aria-label={`Edit ${item.item_name}`}
        className="group flex h-auto flex-col items-stretch justify-start overflow-hidden whitespace-normal rounded-xl border border-gray-200 bg-white p-0 text-left font-normal shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-primary/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2"
      >
        <span className="block aspect-[4/3] w-full shrink-0 overflow-hidden">
          <ItemThumb
            src={imageOf(item)}
            courseName={item.course}
            courseIcon={courses.find((c) => c.name === item.course)?.icon}
            alt={item.item_name}
            iconClassName="h-9 w-9"
            imgClassName="transition-transform duration-300 ease-out motion-safe:[@media(hover:hover)]:group-hover:scale-[1.04]"
          />
        </span>
        <span className="flex flex-1 flex-col p-3">
          <span className="line-clamp-2 text-sm font-medium leading-5 text-gray-900">
            {item.item_name}
            <VariantBadge count={item.variant_count} />
          </span>
          <span className="mt-1 flex h-5 items-center gap-1.5">
            <span className="truncate text-sm text-gray-600">{item.course || ' '}</span>
            {item.special_dish ? <span className="shrink-0 rounded-full bg-amber-50 px-2 text-xs font-medium text-amber-800">Special</span> : null}
            {item.disabled ? <span className="shrink-0 rounded-full bg-red-50 px-2 text-xs font-medium text-red-700">Off</span> : null}
          </span>
          <span className="mt-auto pt-2 text-sm font-semibold tabular-nums text-gray-900">{formatCurrency(item.rate || 0)}</span>
        </span>
      </Button>
    ))}
  </div>
);

/** Table view. The whole row opens the dish. */
export const MenuItemTable: React.FC<ViewProps> = ({ items, courses, imageOf, onEdit }) => (
  <div className="overflow-hidden overflow-x-auto rounded-xl border border-gray-100 bg-white shadow-sm">
    <table className="responsive-table compact-rows w-full text-left text-sm text-gray-600 sm:min-w-[600px]">
      <thead className="border-b border-gray-100 bg-gray-50/80 text-[13px] font-semibold text-gray-600">
        <tr>
          <th className="px-6 py-4">Item Name</th>
          <th className="px-6 py-4">Course</th>
          <th className="px-6 py-4">Standard Rate</th>
          <th className="px-6 py-4 text-center">Special</th>
          <th className="px-6 py-4 text-center">Disabled</th>
        </tr>
      </thead>
      <tbody className="enter-list divide-y divide-gray-100">
        {items.map((item) => (
          <tr
            key={item.item}
            onClick={() => onEdit(item)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onEdit(item);
              }
            }}
            tabIndex={0}
            className="cursor-pointer transition-colors hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          >
            <td className="px-6 py-4 font-semibold text-gray-900">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 shrink-0 sm:h-12 sm:w-12 overflow-hidden rounded-lg border border-gray-100">
                  <ItemThumb
                    src={imageOf(item)}
                    courseName={item.course}
                    courseIcon={courses.find((c) => c.name === item.course)?.icon}
                    alt={item.item_name}
                    iconClassName="h-4 w-4"
                  />
                </div>
                <Button
                  type="button"
                  variant="plain"
                  size="auto"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(item);
                  }}
                  aria-label={`Edit ${item.item_name}`}
                  className="h-auto whitespace-normal p-0 text-left font-semibold text-gray-900"
                >
                  {item.item_name}
                  <VariantBadge count={item.variant_count} />
                </Button>
              </div>
            </td>
            <td data-label="Course" className="px-6 py-4">
              <Badge variant="outline" className="border-gray-200 bg-gray-50 text-xs font-medium text-gray-600">
                {item.course || 'None'}
              </Badge>
            </td>
            <td data-label="Rate" className="px-6 py-4 font-bold text-primary">{formatCurrency(item.rate || 0)}</td>
            <td data-label="Special" className={cn('px-6 py-4', !item.special_dish && 'max-md:!hidden')}>
              <div className="flex justify-center">{item.special_dish ? <Check className="h-4 w-4 text-green-500" /> : <X className="h-4 w-4 text-gray-300" />}</div>
            </td>
            <td data-label="Disabled" className={cn('px-6 py-4', !item.disabled && 'max-md:!hidden')}>
              <div className="flex justify-center">{item.disabled ? <Check className="h-4 w-4 text-red-500" /> : <X className="h-4 w-4 text-gray-300" />}</div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Every course with its icon and a Change icon button that opens the picker under it. */
export const CourseList: React.FC<{
  courses: CourseInfo[];
  items: MenuItemRecord[];
  openCourse: string | null;
  onToggle: (course: string | null) => void;
  onIcon: (course: string, icon: string) => void;
}> = ({ courses, items, openCourse, onToggle, onIcon }) => (
  <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
    {courses.map((c) => {
      const open = openCourse === c.name;
      return (
        <li key={c.name} className="p-2">
          <div className="flex items-center gap-3">
            <span
              className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border', open ? 'border-primary bg-primary-50 text-primary-800' : 'border-gray-200 bg-gray-50 text-gray-600')}
              aria-hidden="true"
            >
              <CourseIcon name={c.icon} courseName={c.name} className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-gray-900">{c.name}</p>
              <p className="text-sm text-gray-600">{items.filter((i) => i.course === c.name).length} dishes</p>
            </div>
            <Button
              type="button"
              variant={open ? 'default' : 'outline'}
              size="sm"
              onClick={() => onToggle(open ? null : c.name)}
              aria-expanded={open}
              aria-label={open ? `Done changing icon of ${c.name}` : `Change icon of ${c.name}`}
              className="shrink-0"
            >
              {open ? 'Done' : 'Change icon'}
            </Button>
          </div>
          {open && (
            <div className="mt-2">
              <CourseIconPicker value={c.icon || ''} courseName={c.name} onChange={(icon) => onIcon(c.name, icon)} />
            </div>
          )}
        </li>
      );
    })}
    {courses.length === 0 && <li className="p-4 text-center text-gray-500">No courses yet.</li>}
  </ul>
);
