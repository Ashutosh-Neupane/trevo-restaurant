import React from 'react';
import { Plus, Trash2, Utensils, X } from 'lucide-react';
import { Button, Input, SegmentedControl, Spinner } from '@trevo/ui';
import { getCurrencySymbol } from '@trevo/core';
import { SearchableSelect } from '../common/SearchableSelect';
import { DishRecipes } from '../stock/DishRecipes';
import type { DishRecipe } from '../../services/stock';
import { FoodMark, ToggleRow } from './MenuBits';
import { loadKitchenStations, type KitchenStation } from '../../services/menu';
import { FOOD_TYPES, NO_FOOD_TYPE, newVariantRow, type NewItemForm, type TrevoMenuRecord, type VariantRow } from './menuTypes';
import type { MenuItemRecord } from './MenuItemViews';

interface DishFormProps {
  branch: string;
  /** The one branch whose stock and food cost the recipe uses ("all branches" has no food cost). */
  recipeBranch?: string;
  newItem: NewItemForm;
  setNewItem: React.Dispatch<React.SetStateAction<NewItemForm>>;
  editingItem: MenuItemRecord | null;
  menus: TrevoMenuRecord[];
  availableCourses: { name: string; icon?: string | null }[];
  creatingItemForRowIndex: number | null;
  photoInput: React.RefObject<HTMLInputElement | null>;
  uploadingImage: boolean;
  onImageFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  variantRows: VariantRow[];
  setVariantRows: React.Dispatch<React.SetStateAction<VariantRow[]>>;
  variantsDirty: React.MutableRefObject<boolean>;
  variantsLoading: boolean;
  recipeVersion: number;
  onEditRecipe: (dish: DishRecipe) => void;
  onAddCourse: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

type Setter = React.Dispatch<React.SetStateAction<NewItemForm>>;

const AUTO_STATION = 'auto';

/** Which kitchen station cooks this dish. Empty: the kitchen of its item group (set in Kitchens & printers). */
const DishStationField: React.FC<{ branch: string; newItem: NewItemForm; setNewItem: Setter }> = ({ branch, newItem, setNewItem }) => {
  const [stations, setStations] = React.useState<KitchenStation[]>([]);
  React.useEffect(() => {
    let active = true;
    loadKitchenStations(branch).then((list) => active && setStations(list)).catch(() => active && setStations([]));
    return () => {
      active = false;
    };
  }, [branch]);
  if (newItem.needs_kitchen === false || stations.length === 0) return null;
  const several = new Set(stations.map((s) => s.branch)).size > 1;
  const label = (s: KitchenStation) => `${s.name}${several && s.branch ? ` (${s.branch})` : ''}${s.on ? '' : ' (off)'}`;
  return (
    <div className="min-[420px]:col-span-2">
      <label htmlFor="dish-station" className="mb-1.5 block font-medium text-gray-700">Kitchen station</label>
      <SearchableSelect
        id="dish-station"
        strict
        value={newItem.kitchen_station === null || newItem.kitchen_station === '' ? AUTO_STATION : newItem.kitchen_station}
        disabled={newItem.kitchen_station === null}
        onChange={(_, value) => setNewItem((prev) => ({ ...prev, kitchen_station: value === AUTO_STATION ? '' : value }))}
        options={[{ value: AUTO_STATION, label: 'Automatic (the kitchen of its item group)' }, ...stations.map((s) => ({ value: s.name, label: label(s) }))]}
      />
      <p className="mt-1 text-xs text-gray-600">Optional. Pick a station to send this dish's ticket there, whatever its item group.</p>
    </div>
  );
};

/** Photo: a drop area to add one, or the picture with Change / Remove. */
const DishPhotoField: React.FC<{ newItem: NewItemForm; setNewItem: Setter; photoInput: React.RefObject<HTMLInputElement | null>; uploadingImage: boolean; onImageFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void }> = ({ newItem, setNewItem, photoInput, uploadingImage, onImageFileChange }) => (
  <div>
    <span className="mb-1.5 block font-medium text-gray-700">Photo</span>
    {newItem.image ? (
      <div className="space-y-2">
        <div className="h-32 overflow-hidden rounded-xl border border-gray-200 bg-gray-50 sm:aspect-square sm:h-auto">
          <img src={newItem.image} alt="" className="h-full w-full object-cover" />
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" className="flex-1" disabled={uploadingImage} onClick={() => photoInput.current?.click()}>
            {uploadingImage ? 'Uploading…' : 'Change photo'}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setNewItem(prev => ({ ...prev, image: '', image_name: '' }))} aria-label="Remove photo">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        <Input id="dish-image-file" ref={photoInput} type="file" accept="image/*" className="hidden" disabled={uploadingImage} onChange={onImageFileChange} />
      </div>
    ) : (
      <label
        htmlFor="dish-image-file"
        className={`flex h-24 cursor-pointer flex-col sm:h-auto sm:aspect-square items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 text-center text-sm text-gray-600 transition hover:border-primary hover:bg-primary-50/40 hover:text-primary-700 ${uploadingImage ? 'pointer-events-none opacity-60' : ''}`}
      >
        {uploadingImage ? <Spinner className="h-5 w-5 text-primary" /> : <Utensils className="h-6 w-6" />}
        <span className="font-medium">{uploadingImage ? 'Uploading…' : 'Add a photo'}</span>
        <span className="hidden text-xs text-gray-400 sm:block">Dishes with photos sell better</span>
        <Input id="dish-image-file" type="file" accept="image/*" className="hidden" disabled={uploadingImage} onChange={onImageFileChange} />
      </label>
    )}
  </div>
);

/** Kinds of the dish with their own price (Chicken, Veg, Buff). */
const DishVariants: React.FC<{ variantRows: VariantRow[]; setVariantRows: React.Dispatch<React.SetStateAction<VariantRow[]>>; variantsDirty: React.MutableRefObject<boolean>; variantsLoading: boolean; dishFoodType: string; dishName: string }> = ({ variantRows, setVariantRows, variantsDirty, variantsLoading, dishFoodType, dishName }) => (
  <div className="rounded-xl border border-gray-200 p-3">
    <div className="flex items-center justify-between">
      <div>
        <p className="text-sm font-semibold text-gray-700">Variants</p>
        <p className="text-sm text-gray-600">
          Kinds of this dish with their own price, e.g. Chicken, Veg, Buff. The POS asks which one.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setVariantRows([...variantRows, newVariantRow()]);
          variantsDirty.current = true;
        }}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add
      </Button>
    </div>
    {variantsLoading && <p className="mt-2 text-xs text-gray-400">Loading variants…</p>}
    {variantRows.length > 0 && (
      <div className="mt-3 space-y-2">
        {variantRows.map((v, i) => {
          const update = (patch: Partial<VariantRow>, dirty = true) => {
            const rows = [...variantRows];
            rows[i] = { ...v, ...patch };
            setVariantRows(rows);
            if (dirty) variantsDirty.current = true;
          };
          const shown = v.food_type || dishFoodType;
          return (
            <div key={v.key} className="rounded-lg bg-gray-50/70 p-1.5">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-expanded={!!v.open}
                  aria-label={`Food type of ${v.label || 'variant'}: ${v.food_type || 'same as dish'}`}
                  title="Food type"
                  onClick={() => update({ open: !v.open }, false)}
                  className={v.open ? 'border-primary' : ''}
                >
                  <FoodMark type={shown} dimmed={!v.food_type} />
                </Button>
                {v.item ? (
                  <div className="min-w-0 flex-1 px-1" title={`Saved as ${v.item}`}>
                    <p className="truncate font-medium text-gray-800">{v.label}</p>
                    <p className="truncate text-xs text-gray-400">{v.item}</p>
                  </div>
                ) : (
                  <Input
                    aria-label={`Variant ${i + 1} name`}
                    placeholder="e.g. Chicken"
                    value={v.label}
                    autoFocus={!v.label}
                    onChange={(e) => update({ label: e.target.value })}
                    className="flex-1 bg-white"
                  />
                )}
                <div className="relative w-28 shrink-0">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{getCurrencySymbol()}</span>
                  <Input
                    aria-label={`Variant ${i + 1} price`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    placeholder="Price"
                    value={v.rate}
                    onChange={(e) => update({ rate: e.target.value })}
                    className="bg-white pl-9"
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove variant ${v.label || i + 1}`}
                  onClick={() => {
                    setVariantRows(variantRows.filter((_, j) => j !== i));
                    variantsDirty.current = true;
                  }}
                >
                  <X className="h-4 w-4 text-gray-400" />
                </Button>
              </div>
              {v.open && (
                <div className="mt-1.5 px-1 pb-1">
                  <SegmentedControl
                    aria-label={`Food type of ${v.label || 'variant'}`}
                    className="flex flex-wrap"
                    size="sm"
                    itemClassName="gap-1.5"
                    value={v.food_type || NO_FOOD_TYPE}
                    onValueChange={(t) => update({ food_type: t === NO_FOOD_TYPE ? '' : t, open: false })}
                    options={[NO_FOOD_TYPE, ...FOOD_TYPES].map((t) => ({
                      value: t,
                      label: <>{t !== NO_FOOD_TYPE && <FoodMark type={t} />}{t === NO_FOOD_TYPE ? `Same as dish${dishFoodType ? ` (${dishFoodType})` : ''}` : t}</>,
                    }))}
                  />
                </div>
              )}
            </div>
          );
        })}
        <p className="text-xs text-gray-400">
          Each variant is saved as its own item (e.g. "Chicken {dishName || 'Momo'}") so bills and kitchen tickets name it exactly.
        </p>
      </div>
    )}
  </div>
);

/** Rarely changed: menu, cooking time and the guest description. */
const DishMoreOptions: React.FC<{ newItem: NewItemForm; setNewItem: Setter; menus: TrevoMenuRecord[]; creatingItemForRowIndex: number | null }> = ({ newItem, setNewItem, menus, creatingItemForRowIndex }) => (
  <details className="group rounded-xl border border-gray-200">
    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 font-medium text-gray-700">
      More options
      <span className="text-xs text-gray-400 group-open:hidden">Menu, cooking time, guest description</span>
    </summary>
    <div className="space-y-4 border-t border-gray-100 p-3">
      {creatingItemForRowIndex === null && menus.length > 1 && (
        <div>
          <label htmlFor="target_menu" className="mb-1.5 block font-medium text-gray-700">Menu</label>
          <SearchableSelect
            id="target_menu"
            value={newItem.target_menu}
            onChange={(_, value) => setNewItem({ ...newItem, target_menu: value })}
            options={menus.map(m => ({ value: m.name, label: m.menu_name || m.name }))}
          />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="dish-prep-time" className="mb-1.5 block font-medium text-gray-700">Cooking time</label>
          <div className="relative">
            <Input
              id="dish-prep-time"
              type="number"
              min={0}
              inputMode="numeric"
              value={newItem.prep_time}
              onChange={(e) => setNewItem({ ...newItem, prep_time: e.target.value })}
              className="pr-10"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">min</span>
          </div>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="dish-description" className="mb-1.5 block font-medium text-gray-700">Description for guests</label>
          <Input
            id="dish-description"
            value={newItem.description}
            maxLength={200}
            placeholder="Shown on the QR menu"
            onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
          />
        </div>
      </div>
    </div>
  </details>
);

/** The add / edit dish form: photo, name, price, course, variants, recipe and options. */
export const DishForm: React.FC<DishFormProps> = ({ branch, recipeBranch, newItem, setNewItem, editingItem, menus, availableCourses, creatingItemForRowIndex, photoInput, uploadingImage, onImageFileChange, variantRows, setVariantRows, variantsDirty, variantsLoading, recipeVersion, onEditRecipe, onAddCourse, onSubmit }) => (
  <form id="dish-form" onSubmit={onSubmit} className="space-y-6 text-sm">
    <div className="grid gap-5 sm:grid-cols-[180px_minmax(0,1fr)]">
      <DishPhotoField newItem={newItem} setNewItem={setNewItem} photoInput={photoInput} uploadingImage={uploadingImage} onImageFileChange={onImageFileChange} />


      {/* Everyday fields */}
      <div className="space-y-4">
        <div>
          <label htmlFor="dish-name" className="mb-1.5 block font-medium text-gray-700">
            Dish name <span className="text-red-500">*</span>
          </label>
          <Input
            id="dish-name"
            value={newItem.item_name}
            onChange={(e) => setNewItem({ ...newItem, item_name: e.target.value })}
            required
            autoFocus={!editingItem}
            placeholder="e.g. Momo"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="dish-price" className="mb-1.5 block font-medium text-gray-700">
              Price ({getCurrencySymbol()}) <span className="text-red-500">*</span>
            </label>
            <Input
              id="dish-price"
              type="number"
              inputMode="decimal"
              min={0}
              value={newItem.rate}
              onChange={(e) => setNewItem({ ...newItem, rate: e.target.value })}
              required
            />
            {variantRows.length > 0 && <p className="mt-1 text-xs text-gray-400">Set to the cheapest variant on save</p>}
          </div>
          <div>
            <label htmlFor="course" className="mb-1.5 block font-medium text-gray-700">Course</label>
            <SearchableSelect
              id="course"
              value={newItem.course}
              onChange={(_, value) => {
                if (value === 'CREATE_NEW_COURSE') {
                  onAddCourse();
                } else {
                  setNewItem({ ...newItem, course: value });
                }
              }}
              options={[
                { value: '', label: 'None' },
                ...availableCourses.map(c => ({ value: c.name, label: c.name })),
                { value: 'CREATE_NEW_COURSE', label: '+ Create New Course' }
              ]}
            />
          </div>
        </div>

        <div>
          <span className="mb-1.5 block font-medium text-gray-700">Food type</span>
          <SegmentedControl
            aria-label="Food type"
            className="grid w-full grid-cols-4"
            itemClassName="gap-1.5 px-2 text-xs"
            value={newItem.food_type || NO_FOOD_TYPE}
            onValueChange={(v) => setNewItem({ ...newItem, food_type: v === NO_FOOD_TYPE ? '' : v })}
            options={[NO_FOOD_TYPE, ...FOOD_TYPES].map((t) => ({
              value: t,
              label: <>{t !== NO_FOOD_TYPE && <FoodMark type={t} />}{t === NO_FOOD_TYPE ? 'Not set' : t}</>,
            }))}
          />
        </div>

        <div className="grid gap-3 min-[420px]:grid-cols-2">
          <ToggleRow
            label="On the menu"
            hint="Off hides it everywhere"
            checked={!newItem.disabled}
            onChange={(v) => setNewItem({ ...newItem, disabled: !v })}
          />
          <ToggleRow
            label="Chef's special"
            hint="Shown first to guests"
            checked={newItem.special_dish}
            onChange={(v) => setNewItem({ ...newItem, special_dish: v })}
          />
          <ToggleRow
            label="Needs the kitchen"
            hint="Off for cakes, bottles, counter items"
            checked={newItem.needs_kitchen !== false}
            onChange={(v) => setNewItem({ ...newItem, needs_kitchen: v })}
          />
          <DishStationField branch={branch} newItem={newItem} setNewItem={setNewItem} />
        </div>
      </div>
    </div>

    {creatingItemForRowIndex === null && (
      <DishVariants variantRows={variantRows} setVariantRows={setVariantRows} variantsDirty={variantsDirty} variantsLoading={variantsLoading} dishFoodType={newItem.food_type} dishName={newItem.item_name} />
    )}


    {editingItem ? (
      <DishRecipes branch={recipeBranch || branch} dish={editingItem.item} version={recipeVersion} onEdit={onEditRecipe} />
    ) : (
      creatingItemForRowIndex === null && <p className="text-sm text-gray-600">Save the dish first, then open it again to add its recipe.</p>
    )}

    <DishMoreOptions newItem={newItem} setNewItem={setNewItem} menus={menus} creatingItemForRowIndex={creatingItemForRowIndex} />
  </form>
);
