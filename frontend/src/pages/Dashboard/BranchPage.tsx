import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useBranchContext } from '../../context/BranchContext';
import { Building2, Plus } from 'lucide-react';
import { Button, showToast, PageHeader, EmptyState, SkeletonRows } from '@trevo/ui';
import SideDrawer from '../../components/layout/SideDrawer';
import { parseFrappeError } from '@trevo/core';
import { dashboardService } from '../../services/dashboard';
import { AddBranchForm } from '../../components/branches/AddBranchForm';
import { BranchDetailView } from '../../components/branches/BranchDetailView';
import { BranchTable } from '../../components/branches/BranchTable';
import { createEmptyBranchForm, createEmptyRestaurantForm, type BranchData, type BranchForm, type RestaurantData, type RestaurantForm } from '../../components/branches/branchTypes';
import { createBranch, formSnapshot, loadBranchDetails, loadBranchList, saveBranch, savedSnapshot } from '../../services/branches';
import { useStableRowKey } from '../../hooks/useStableRowKey';

export const BranchPage: React.FC = () => {
  const { activeBranchId } = useBranchContext();
  const getRowKey = useStableRowKey();
  const [branchList, setBranchList] = useState<BranchData[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<BranchData | null>(null);
  const [isEditMode, setIsEditMode] = useState<boolean>(false);

  const branchData = useRef<BranchData | null>(null);
  const [restaurantData, setRestaurantData] = useState<RestaurantData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  // Branch form fields
  const [branchForm, setBranchForm] = useState<BranchForm>(createEmptyBranchForm);
  // Restaurant form fields
  const [restaurantForm, setRestaurantForm] = useState<RestaurantForm>(createEmptyRestaurantForm);

  // Linked data
  const [menus, setMenus] = useState<{ name: string; menu_name?: string }[]>([]);
  const [rooms, setRooms] = useState<{ name: string; room_name?: string }[]>([]);

  const [isAddDrawerOpen, setIsAddDrawerOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    branchName: '', tables: '6', invoicePrefix: '', address: ''
  });
  const fetchBranchList = useCallback(async (isCurrent: () => boolean = () => true) => {
    setLoading(true);
    try {
      const list = await loadBranchList();
      if (isCurrent()) setBranchList(list);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  const fetchLinkedData = useCallback(async (isCurrent: () => boolean = () => true) => {
    try {
      const [menuRes, roomRes] = await Promise.all([
        dashboardService.getModuleRecords<{ name: string; menu_name?: string }>('Trevo Menu', 'all'),
        dashboardService.getModuleRecords<{ name: string; room_name?: string }>('Trevo Room', 'all'),
      ]);
      if (isCurrent()) {
        setMenus(menuRes || []);
        setRooms(roomRes || []);
      }
    } catch {
      // silently ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchLinkedData(() => active);
    void fetchBranchList(() => active);
    return () => {
      active = false;
    };
  }, [activeBranchId, fetchBranchList, fetchLinkedData]);

  const fetchDetails = async (branchName: string) => {
    setLoading(true);
    try {
      const details = await loadBranchDetails(branchName);
      branchData.current = details.branch;
      setBranchForm(details.branchForm);
      setRestaurantData(details.restaurant);
      setRestaurantForm(details.restaurantForm);
    } catch (err) {
      console.error('Failed to fetch branch details:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleBranchView = (branch: BranchData) => {
    setIsEditMode(false);
    setSelectedBranch(branch);
    fetchDetails(branch.name);
  };

  const handleBranchEdit = (branch: BranchData) => {
    setIsEditMode(true);
    setSelectedBranch(branch);
    fetchDetails(branch.name);
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addForm.branchName || !addForm.branchName.trim()) {
      showToast.error('Branch Name is required');
      return;
    }
    setSaving(true);
    try {
      const created = await createBranch(addForm);
      if (!created) {
        showToast.error('Could not determine a valid user for Branch creation');
        return;
      }
      showToast.success('Branch created successfully');
      setIsAddDrawerOpen(false);
      fetchBranchList();
      fetchLinkedData();
    } catch (err: unknown) {
      showToast.error(parseFrappeError(err, 'Failed to create Branch'));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!selectedBranch) return;

    // Validate invoice series prefix
    if (!restaurantForm.invoice_series_prefix || !restaurantForm.invoice_series_prefix.trim()) {
      showToast.error('Invoice Series Prefix is required');
      return;
    }

    const before = savedSnapshot(selectedBranch, branchData.current, restaurantData);
    const after = formSnapshot(branchForm, restaurantForm, branchData.current);
    if (JSON.stringify(before) === JSON.stringify(after)) {
      showToast.warning('No changes in document');
      return;
    }

    setSaving(true);
    try {
      const currentBranchName = await saveBranch(selectedBranch, branchForm, restaurantForm, restaurantData);
      showToast.success('Branch saved successfully');
      await fetchDetails(currentBranchName);
      await fetchBranchList();
      setIsEditMode(false); // Return to read-only View Mode after successful save
    } catch (err: unknown) {
      showToast.error(parseFrappeError(err, 'Failed to update branch settings'));
    } finally {
      setSaving(false);
    }
  };

  // Render Branch Detail View
  if (selectedBranch) {
    return (
      <BranchDetailView
        onNumbersFixed={() => fetchDetails(selectedBranch.name)}
        selectedBranch={selectedBranch}
        branchForm={branchForm}
        setBranchForm={setBranchForm}
        restaurantForm={restaurantForm}
        setRestaurantForm={setRestaurantForm}
        restaurantData={restaurantData}
        menus={menus}
        rooms={rooms}
        isEditMode={isEditMode}
        setIsEditMode={setIsEditMode}
        loading={loading}
        saving={saving}
        handleSave={handleSave}
        getRowKey={getRowKey}
        onBack={() => setSelectedBranch(null)}
      />
    );
  }

  // Render Main Branch List View
  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Branches"
        description="Your restaurant locations and their opening details."
        actions={
          <>
          <Button
            onClick={() => setIsAddDrawerOpen(true)}
            className="gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add branch</span>
          </Button>
          </>
        }
      />

      {/* Branch List Table */}
      {loading ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <SkeletonRows rows={5} />
        </div>
      ) : branchList.length === 0 ? (
        <EmptyState
          icon={<Building2 />}
          title="No branches yet"
          text="Add your first branch to set up menus, tables and billing."
          action={
            <Button onClick={() => setIsAddDrawerOpen(true)} className="gap-1.5">
              <Plus className="w-4 h-4" />
              <span>Add branch</span>
            </Button>
          }
        />
      ) : (
        <BranchTable branches={branchList} onView={handleBranchView} onEdit={handleBranchEdit} />
      )}

      {/* Add Branch Drawer */}
      <SideDrawer
        isOpen={isAddDrawerOpen}
        onClose={() => setIsAddDrawerOpen(false)}
        title="Add Branch"
      >
        <AddBranchForm
          addForm={addForm}
          setAddForm={setAddForm}
          saving={saving}
          onSubmit={handleAddBranch}
          onCancel={() => setIsAddDrawerOpen(false)}
        />
      </SideDrawer>
    </div>
  );
};

export default BranchPage;
