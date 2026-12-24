import React from 'react';
import { ArrowLeft, Edit2, Save } from 'lucide-react';
import { Button, Card, SkeletonRows } from '@trevo/ui';
import { BranchInfoSection, MenuSection, OrderTypeMenuSection, ReservationSection, RestaurantInfoSection, RoomSection } from './BranchSections';
import type { BranchData, BranchForm, RestaurantData, RestaurantForm } from './branchTypes';

interface BranchDetailViewProps {
  selectedBranch: BranchData;
  branchForm: BranchForm;
  setBranchForm: React.Dispatch<React.SetStateAction<BranchForm>>;
  restaurantForm: RestaurantForm;
  setRestaurantForm: React.Dispatch<React.SetStateAction<RestaurantForm>>;
  restaurantData: RestaurantData | null;
  menus: { name: string; menu_name?: string }[];
  rooms: { name: string; room_name?: string }[];
  isEditMode: boolean;
  setIsEditMode: (on: boolean) => void;
  loading: boolean;
  saving: boolean;
  handleSave: () => void;
  getRowKey: (row: object) => string | number;
  onBack: () => void;
  /** Called after every branch was given its own numbers, to load this branch again. */
  onNumbersFixed: () => void;
}

/** One branch: opening details, menus per room and order type, reservations. */
export const BranchDetailView: React.FC<BranchDetailViewProps> = ({ selectedBranch, branchForm, setBranchForm, restaurantForm, setRestaurantForm, restaurantData, menus, rooms, isEditMode, setIsEditMode, loading, saving, handleSave, getRowKey, onBack, onNumbersFixed }) => (
  <div className="enter-fade space-y-6">
    {/* Navigation & Action Header */}
    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-gray-200">
      <div className="flex w-full min-w-0 flex-col items-start gap-3 sm:w-auto sm:flex-row sm:items-center">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onBack()}
          className="h-11 shrink-0 gap-1.5 text-gray-700 hover:text-primary md:h-9"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </Button>
        <div aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-gray-200 sm:block" />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold text-gray-900">Branch: {selectedBranch.branch_name || selectedBranch.name}</h1>
          <p className="truncate text-sm text-gray-600">
            Address: {branchForm.address || 'Not specified'}
          </p>
        </div>
      </div>

      {isEditMode ? (
        <Button
          type="button"
          onClick={() => handleSave()}
          disabled={saving}
          className="h-11 w-full shrink-0 font-semibold md:h-9 md:w-24"
        >
          <Save className="w-4 h-4 mr-1.5 shrink-0" />
          <span>Save</span>
        </Button>
      ) : (
        <Button
          type="button"
          onClick={() => setIsEditMode(true)}
          className="h-11 w-full shrink-0 font-semibold md:h-9 md:w-24"
        >
          <Edit2 className="w-4 h-4 mr-1.5 shrink-0" />
          <span>Edit</span>
        </Button>
      )}
    </div>

    {/* Unified Branch Details Container */}
    {loading ? (
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <SkeletonRows rows={5} />
      </div>
    ) : (
      <Card className="space-y-8 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:p-6">
        <BranchInfoSection branchForm={branchForm} setBranchForm={setBranchForm} isEditMode={isEditMode} />
        <RestaurantInfoSection restaurantForm={restaurantForm} setRestaurantForm={setRestaurantForm} restaurantData={restaurantData} isEditMode={isEditMode} onNumbersFixed={onNumbersFixed} />
        <MenuSection restaurantForm={restaurantForm} setRestaurantForm={setRestaurantForm} restaurantData={restaurantData} menus={menus} rooms={rooms} isEditMode={isEditMode} getRowKey={getRowKey} />
        <RoomSection restaurantForm={restaurantForm} setRestaurantForm={setRestaurantForm} restaurantData={restaurantData} rooms={rooms} isEditMode={isEditMode} />
        <OrderTypeMenuSection restaurantForm={restaurantForm} setRestaurantForm={setRestaurantForm} restaurantData={restaurantData} menus={menus} isEditMode={isEditMode} getRowKey={getRowKey} />
        <ReservationSection branchForm={branchForm} setBranchForm={setBranchForm} isEditMode={isEditMode} />
      </Card>
    )}
  </div>
);
