import { useCallback, useEffect, useMemo, useState } from 'react';
import { parseFrappeError } from '@trevo/core';
import {
  checkPOSOpening,
  getDayStart,
  getTillSession,
  validatePOSClose,
  POSOpeningEntryRef,
} from '../lib/pos-opening-api';
import { getChecklist } from '../lib/checklist-api';
import { usePOSStore } from '../store/pos-store';
import { useRootStore } from '../store/root-store';
import POSOpeningDialog from './POSOpeningDialog';
import POSOpeningScreen from './POSOpeningScreen';
import ChecklistGateDialog from './ChecklistGateDialog';
import POSClosingDialog from './POSClosingDialog';
import { t } from '../i18n';

interface POSOpeningProviderProps {
  children: React.ReactNode;
}

export type OpeningBlockingState =
  | 'permissionDenied'
  | 'dailyClosePending'
  | 'mainCashierNotOpen'
  | 'crossCompanyOpen'
  | 'genericError';

function normalizeOpenEntries(
  message: number | POSOpeningEntryRef[]
): POSOpeningEntryRef[] | null {
  if (message === 1) return null;
  if (!Array.isArray(message)) return null;
  return message.filter(
    (entry): entry is POSOpeningEntryRef =>
      !!entry && typeof entry === 'object' && 'name' in entry
  );
}

function isFromEarlierDay(start: string | undefined, dayStart: string): boolean {
  return !!start && start.slice(0, 19) < dayStart.slice(0, 19);
}

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as Record<string, unknown>;
  if (typeof e.httpStatus === 'number') return e.httpStatus;
  if (typeof e.status === 'number') return e.status;
  if (typeof e.statusCode === 'number') return e.statusCode;
  return undefined;
}

const POSOpeningProvider = ({ children }: POSOpeningProviderProps) => {
  const [isLoading, setIsLoading] = useState(true);
  const [blockingState, setBlockingState] = useState<OpeningBlockingState | null>(null);
  const [blockingMessage, setBlockingMessage] = useState<string>('');
  const [existingEntry, setExistingEntry] = useState<(POSOpeningEntryRef & { can_close?: boolean }) | null>(null);
  // Set once checkPOSOpening() confirms the POS is open but today's Opening
  // checklist log isn't status="Complete" yet. Takes priority over the
  // daily-close check below -- the cashier must clear the checklist before
  // we even look at whether a previous session needs closing.
  const [needsOpeningChecklist, setNeedsOpeningChecklist] = useState(false);
  // True once the cashier taps "Close Now" from the dailyClosePending
  // blocking dialog -- renders the real POSClosingDialog instead of just
  // telling them to contact a manager.
  const [showClosingDialog, setShowClosingDialog] = useState(false);

  const { posProfile, showVoluntaryClosing, setShowVoluntaryClosing, openingCheckVersion } = usePOSStore();
  const { user } = useRootStore();

  const canAccessDesk = useMemo(() => !!user?.roles?.includes('System Manager'), [user]);

  const clearBlockingState = useCallback(() => {
    setBlockingState(null);
    setBlockingMessage('');
    setShowClosingDialog(false);
  }, []);

  const handleScreenError = useCallback(
    (state: OpeningBlockingState, message?: string) => {
      setBlockingState(state);
      setBlockingMessage(message || '');
    },
    []
  );

  const checkPOSStatus = useCallback(async () => {
    if (!posProfile) return;

    setIsLoading(true);
    clearBlockingState();
    setExistingEntry(null);
    setNeedsOpeningChecklist(false);

    try {
      const [response, dayStart] = await Promise.all([
        checkPOSOpening(user?.name),
        getDayStart(posProfile.name),
      ]);

      const entries = normalizeOpenEntries(response.message);
      if (!entries || entries.length === 0) {
        // No session of their own: join the one already open on this counter.
        const till = await getTillSession();
        if (till) {
          setExistingEntry(till);
          if (isFromEarlierDay(till.period_start_date, dayStart)) {
            // Same screen for everyone; only people who may close it get the button.
            setBlockingState('dailyClosePending');
          }
          setIsLoading(false);
          return;
        }

        // Nobody has opened the counter -> the native opening screen.
        if (response.message === 1 && posProfile.custom_daily_pos_close === 1) {
          const closeResponse = await validatePOSClose(posProfile.name);
          if (closeResponse.message === 'Failed') {
            setBlockingState('dailyClosePending');
          }
        }
        setIsLoading(false);
        return;
      }

      // `branch` is intentionally NOT part of this comparison: the backing
      // API here (ERPNext's standard `check_opening_entry`) never returns a
      // `branch` field at all -- confirmed live, its response only ever
      // carries `name`/`company`/`pos_profile`/`period_start_date`. Requiring
      // it to match meant `entry.branch === posProfile.branch` was
      // `undefined === "<real branch>"`, always false, so this fired a false
      // "Open Session Elsewhere" block for every single cashier immediately
      // after every successful open. `company` + `pos_profile` alone is a
      // correct match in this app's data model (one POS Profile always
      // belongs to exactly one branch).
      const matchingEntry =
        entries.find(
          (entry) =>
            entry.pos_profile === posProfile.name &&
            entry.company === posProfile.company
        ) || entries[0];

      // These are the user's own open sessions (ERPNext's check_opening_entry lists only those), and a person may always
      // close their own session: without this, the owner of yesterday's session was told to "ask a manager".
      setExistingEntry({ ...matchingEntry, can_close: true });

      const isSameContext =
        matchingEntry.company === posProfile.company &&
        matchingEntry.pos_profile === posProfile.name;

      if (!isSameContext) {
        setBlockingState('crossCompanyOpen');
        setIsLoading(false);
        return;
      }

      // ERPNext refuses every order and payment while the session is from an earlier
      // day, whatever the "daily close" setting says, so closing it comes first.
      if (isFromEarlierDay(matchingEntry.period_start_date, dayStart)) {
        setBlockingState('dailyClosePending');
        setIsLoading(false);
        return;
      }

      // Gate on the Opening checklist before the daily-close check below --
      // the cashier must clear it before we look at whether a previous
      // session needs closing.
      if (posProfile.name) {
        try {
          const { logStatus } = await getChecklist(posProfile.name, 'Opening');
          if (logStatus !== 'Complete') {
            setNeedsOpeningChecklist(true);
            setIsLoading(false);
            return;
          }
        } catch (error) {
          console.error('Failed to check opening checklist status:', error);
          // On error, block on the checklist for safety.
          setNeedsOpeningChecklist(true);
          setIsLoading(false);
          return;
        }
      }

      if (posProfile.custom_daily_pos_close === 1) {
        const closeResponse = await validatePOSClose(posProfile.name);
        if (closeResponse.message === 'Failed') {
          setBlockingState('dailyClosePending');
          setIsLoading(false);
          return;
        }
      }

      setIsLoading(false);
    } catch (error) {
      console.error('Failed to check POS opening status:', error);

      const serverMessage = parseFrappeError(error, '');
      const status = getHttpStatus(error);
      const fallbackMessage =
        error instanceof Error ? error.message : t('errors.posOpening.load_failed');
      const message = serverMessage || fallbackMessage;

      if (status === 403 || /permission/i.test(message)) {
        setBlockingState('permissionDenied');
      } else if (/main cashier/i.test(message)) {
        setBlockingState('mainCashierNotOpen');
        setBlockingMessage(message);
      } else {
        setBlockingState('genericError');
        setBlockingMessage(message);
      }

      setIsLoading(false);
    }
  }, [posProfile, user?.name, clearBlockingState]);

  const handleOpeningSuccess = useCallback(() => {
    clearBlockingState();
    checkPOSStatus();
  }, [clearBlockingState, checkPOSStatus]);

  const handleClosingSuccess = useCallback(() => {
    clearBlockingState();
    checkPOSStatus();
  }, [clearBlockingState, checkPOSStatus]);

  useEffect(() => {
    if (posProfile) {
      checkPOSStatus();
    }
    // openingCheckVersion: the day was closed (or opened) somewhere else in the app, so ask the server again.
  }, [posProfile, checkPOSStatus, openingCheckVersion]);

  if (isLoading) {
    return (
      <div className="fixed inset-0 bg-white flex items-center justify-center z-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">{t('common.checking_pos_status')}</p>
        </div>
      </div>
    );
  }

  if (showClosingDialog && posProfile) {
    return (
      <POSClosingDialog
        openingEntryName={blockingState === 'crossCompanyOpen' ? existingEntry?.name : undefined}
        openingProfileName={blockingState === 'crossCompanyOpen' ? existingEntry?.pos_profile : undefined}
        open={showClosingDialog}
        onOpenChange={(open) => {
          if (!open) setShowClosingDialog(false);
        }}
        onClosingSubmitted={handleClosingSuccess}
      />
    );
  }

  if (blockingState) {
    return (
      <POSOpeningDialog
        state={blockingState}
        message={blockingMessage}
        existingEntry={existingEntry}
        posProfileName={posProfile?.name}
        canAccessDesk={canAccessDesk}
        onRetry={checkPOSStatus}
        onCloseNow={
          (blockingState === 'dailyClosePending' && existingEntry?.can_close) || blockingState === 'crossCompanyOpen'
            ? () => setShowClosingDialog(true)
            : undefined
        }
      />
    );
  }

  // Block on the Opening checklist until it's submitted as Complete.
  if (needsOpeningChecklist && posProfile?.name) {
    return (
      <ChecklistGateDialog
        posProfile={posProfile.name}
        checklistType="Opening"
        onComplete={() => {
          setNeedsOpeningChecklist(false);
          checkPOSStatus();
        }}
      />
    );
  }

  if (!existingEntry) {
    return (
      <POSOpeningScreen
        onSuccess={handleOpeningSuccess}
        onError={handleScreenError}
      />
    );
  }

  return (
    <>
      {children}
      {/*
        Voluntary close (Header menu "Close Shift"), distinct from the
        dailyClosePending forced path above. Rendered as an overlay
        alongside children -- rather than replacing them, like the forced
        path does -- since the cashier is choosing to close their own
        current, non-stale session and should be able to back out without
        losing their place in the app.
      */}
      {showVoluntaryClosing && (
        <POSClosingDialog
          open={showVoluntaryClosing}
          onOpenChange={(open) => {
            if (!open) setShowVoluntaryClosing(false);
          }}
          onClosingSubmitted={() => {
            setShowVoluntaryClosing(false);
            checkPOSStatus();
          }}
        />
      )}
    </>
  );
};

export default POSOpeningProvider;
