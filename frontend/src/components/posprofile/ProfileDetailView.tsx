import React from 'react';
import { ArrowLeft, Edit2, Printer, Save, Settings2, Shield } from 'lucide-react';
import { Button, Card, SegmentedControl } from '@trevo/ui';
import { DetailsTab, PrintSettingsTab, UsersPaymentsTab } from './ProfileTabs';
import type { DetailTab, PosProfileForm, PosProfileOptions, PosProfileRecord } from './profileTypes';

interface ProfileDetailViewProps {
  profile: PosProfileRecord;
  form: PosProfileForm;
  setProfileForm: React.Dispatch<React.SetStateAction<PosProfileForm>>;
  options: PosProfileOptions;
  isEditMode: boolean;
  onEditModeChange: (on: boolean) => void;
  saving: boolean;
  onSave: (e?: React.FormEvent) => void;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onBack: () => void;
  getRowKey: (row: object) => string | number;
}

/** One billing counter: its details, print settings, staff and payment methods. */
export const ProfileDetailView: React.FC<ProfileDetailViewProps> = ({ profile, form, setProfileForm, options, isEditMode, onEditModeChange, saving, onSave, tab, onTabChange, onBack, getRowKey }) => (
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
          <h1 className="text-lg font-bold leading-tight text-gray-900 max-sm:line-clamp-2 sm:truncate">Billing counter: {profile.name}</h1>
          <p className="text-sm text-gray-500 sm:truncate">
            Company: {profile.company || 'Restaurant'} &bull; Branch: {profile.branch || 'Main Branch'}
          </p>
        </div>
      </div>
      {isEditMode ? (
        <Button
          type="button"
          onClick={() => onSave()}
          disabled={saving}
          className="h-11 w-full shrink-0 font-semibold md:h-9 md:w-24"
        >
          <Save className="w-4 h-4 mr-1.5 shrink-0" />
          <span>Save</span>
        </Button>
      ) : (
        <Button
          type="button"
          onClick={() => onEditModeChange(true)}
          className="h-11 w-full shrink-0 font-semibold md:h-9 md:w-24"
        >
          <Edit2 className="w-4 h-4 mr-1.5 shrink-0" />
          <span>Edit</span>
        </Button>
      )}
    </div>

    {/* Detail Tabs */}
    <SegmentedControl
      aria-label="Profile sections"
      className="max-w-full overflow-x-auto"
      itemClassName="gap-2 px-4"
      value={tab}
      onValueChange={(v) => onTabChange(v)}
      options={[
        { value: 'details', label: <><Settings2 className="w-4 h-4" /><span>Details</span></> },
        { value: 'print_settings', label: <><Printer className="w-4 h-4" /><span>Print Settings</span></> },
        { value: 'users_payments', label: <><Shield className="w-4 h-4" /><span>Staff & Payments</span></> },
      ]}
    />

    {/* Tab Contents */}
    <Card key={tab} className="enter-fade rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:p-6">
      <form onSubmit={onSave} className="space-y-6 text-sm">
        {/* DETAILS TAB */}
        {tab === 'details' && <DetailsTab form={form} setProfileForm={setProfileForm} options={options} isEditMode={isEditMode} />}

        {/* PRINT SETTINGS TAB */}
        {tab === 'print_settings' && <PrintSettingsTab form={form} setProfileForm={setProfileForm} isEditMode={isEditMode} />}

        {/* USERS & PAYMENTS TAB */}
        {tab === 'users_payments' && <UsersPaymentsTab form={form} setProfileForm={setProfileForm} options={options} isEditMode={isEditMode} getRowKey={getRowKey} />}
      </form>
    </Card>
  </div>
);
