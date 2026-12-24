import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { call, getLoggedUser, getUserRoles, logout } from '@trevo/core';
import {
  Avatar,
  AvatarFallback,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@trevo/ui';
import { AlertTriangle, Bell, Building2, Check, CheckCircle2, ChevronDown, Info, LogOut, Monitor, RefreshCw, Settings, Store, X } from 'lucide-react';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  type: 'info' | 'warning' | 'success';
  read: boolean;
}

interface NotificationRecord {
  name: string;
  subject?: string | null;
  email_content?: string | null;
  creation?: string | null;
  read?: boolean | 0 | 1;
}

export interface UserInfo {
  fullName: string;
  email: string;
  isSystemAdmin: boolean;
}

/** Who is signed in. */
export function useUserInfo(): UserInfo {
  const [userInfo, setUserInfo] = useState<UserInfo>({ fullName: 'Admin User', email: '', isSystemAdmin: false });
  useEffect(() => {
    const fetchUser = async () => {
      try {
        const userId = await getLoggedUser();
        if (userId) {
          const roles = await getUserRoles(userId);
          setUserInfo({ fullName: roles.full_name || 'Admin User', email: userId, isSystemAdmin: roles.roles.includes('System Manager') });
        }
      } catch (e) {
        console.error('Failed to fetch user', e);
      }
    };
    void fetchUser();
  }, []);
  return userInfo;
}

/** Notification Log keeps HTML ("<ul><li>Pizza ×8</li></ul>"); show it as plain text. */
function plainText(html: string): string {
  if (!html || !/[<&]/.test(html)) return (html || '').trim();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('li').forEach((li) => li.append(document.createTextNode('; ')));
  return (doc.body.textContent || '').replace(/\s*;\s*$/, '').replace(/\s+/g, ' ').trim();
}

/** "10 Dec, 11:05" (with the year when it is not this year) instead of "2026-12-10 11:05:08.757930". */
function shortTime(stamp: string): string {
  const d = new Date(stamp.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return stamp;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}

/** The latest notifications, and a way to mark them read on screen. */
export function useNotifications() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const res = await call<{ message?: NotificationRecord[] }>('frappe.client.get_list', {
          doctype: 'Notification Log',
          fields: ['name', 'subject', 'email_content', 'creation', 'read'],
          limit_page_length: 5,
        });
        if (res && res.message) {
          setNotifications(
            res.message.map((n) => ({
              id: n.name,
              title: plainText(n.subject || '') || 'Notification',
              message: plainText(n.email_content || ''),
              timestamp: n.creation || '',
              type: 'info' as const,
              read: !!n.read,
            }))
          );
        }
      } catch (e) {
        console.error('Failed to fetch notifications', e);
      }
    };
    void fetchNotifications();
  }, []);
  const markAllRead = () => setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  return { notifications, unreadCount: notifications.filter((n) => !n.read).length, markAllRead };
}

interface BranchSwitcherProps {
  activeBranchId: string;
  activeBranchName?: string;
  branches: { id: string; name: string }[];
  onChange: (id: string) => void;
}

/** Only shown for sites with more than one branch. */
export const BranchSwitcher: React.FC<BranchSwitcherProps> = ({ activeBranchId, activeBranchName, branches, onChange }) => {
  const [isBranchDropdownOpen, setIsBranchDropdownOpen] = useState(false);
  const branchMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (branchMenuRef.current && !branchMenuRef.current.contains(event.target as Node)) setIsBranchDropdownOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
      <div className="relative" ref={branchMenuRef}>
      <Button
        type="button"
        variant="plain"
        onClick={() => setIsBranchDropdownOpen(!isBranchDropdownOpen)}
        aria-haspopup="menu"
        aria-expanded={isBranchDropdownOpen}
        className="h-11 gap-2 border border-primary-200 bg-primary-50 px-3 font-medium text-primary-800 hover:bg-primary-100/70"
      >
        <Building2 className="h-4 w-4" />
        <span className="max-w-[110px] truncate sm:max-w-[160px]">
          {activeBranchId === 'all' ? 'All branches' : activeBranchName || 'Select branch'}
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${isBranchDropdownOpen ? 'rotate-180' : ''}`} />
      </Button>
      {isBranchDropdownOpen && (
        <div className="absolute right-0 z-50 mt-2 w-64 rounded-xl border border-gray-200 bg-white py-1.5 shadow-lg">
          <div className="px-3 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-gray-400">Active branch</div>
          {[{ id: 'all', name: 'All branches' }, ...branches.map((b) => ({ id: b.id, name: b.name }))].map((b) => (
            <Button
              key={b.id}
              type="button"
              variant="plain"
              size="auto"
              onClick={() => {
                onChange(b.id);
                setIsBranchDropdownOpen(false);
              }}
              className={`min-h-11 w-full justify-between rounded-none px-3 py-2 text-left text-sm ${
                activeBranchId === b.id ? 'bg-primary-50 font-semibold text-primary-800' : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                {b.id === 'all' && <Store className="h-4 w-4" />}
                <span className="truncate">{b.name}</span>
              </span>
              {activeBranchId === b.id && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};

export const AccountMenu: React.FC<{ userInfo: UserInfo; initials: string }> = ({ userInfo, initials }) => {
  const navigate = useNavigate();
  const handleClearCache = () => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.reload();
  };
  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // Ignore logout errors
    } finally {
      window.location.href = '/login?redirect-to=%2Fpos';
    }
  };
  return (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="auto"
        className="min-h-11 min-w-11 gap-2 p-1"
        aria-label="Account menu"
      >
        <Avatar className="h-8 w-8">
          <AvatarFallback>{initials || 'U'}</AvatarFallback>
        </Avatar>
        <span className="hidden max-w-[140px] truncate text-sm font-medium text-gray-700 md:inline">{userInfo.fullName}</span>
        <ChevronDown className="hidden h-4 w-4 text-gray-400 md:block" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-60">
      <DropdownMenuLabel className="font-normal">
        <p className="truncate text-sm font-semibold text-gray-900">{userInfo.fullName}</p>
        <p className="truncate text-xs text-gray-500">{userInfo.email}</p>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => navigate('/settings')}>
        <Settings className="h-4 w-4" /> Settings
      </DropdownMenuItem>
      {userInfo.isSystemAdmin && (
        <DropdownMenuItem onSelect={() => window.open('/app', '_blank', 'noopener,noreferrer')}>
          <Monitor className="h-4 w-4" /> Frappe Desk
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={handleClearCache}>
        <RefreshCw className="h-4 w-4" /> Clear cache
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem destructive onSelect={handleLogout}>
        <LogOut className="h-4 w-4" /> Log out
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
  );
};

interface NotificationsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkAllRead: () => void;
}

export const NotificationsSheet: React.FC<NotificationsSheetProps> = ({ open, onOpenChange, notifications, unreadCount, onMarkAllRead }) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="right" hideClose className="max-w-md border-gray-200 bg-white p-0">
      <SheetHeader className="flex-row items-center justify-between gap-0 border-b border-gray-200 bg-gray-50 px-4 py-4 pe-4">
        <SheetTitle className="flex items-center gap-2 text-base font-semibold text-gray-900">
          <Bell className="h-5 w-5 text-primary" />
          Notifications
          {unreadCount > 0 && (
            <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-white" aria-label={`${unreadCount} unread`}>
              {unreadCount}
            </span>
          )}
        </SheetTitle>

        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <Button type="button" variant="link" size="sm" onClick={onMarkAllRead} className="text-xs">
              Mark all read
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onOpenChange(false)}
            className="text-gray-400 hover:text-gray-600"
            aria-label="Close notifications"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
      </SheetHeader>

      <div className="flex-1 divide-y divide-gray-100 overflow-y-auto">
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-gray-500">
            No new notifications
          </div>
        ) : (
          notifications.map((item) => (
            <div
              key={item.id}
              className={`p-4 transition-colors ${
                item.read ? 'bg-white' : 'bg-blue-50/40'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {item.type === 'info' && <Info className="h-5 w-5 text-blue-500" />}
                  {item.type === 'warning' && <AlertTriangle className="h-5 w-5 text-amber-500" />}
                  {item.type === 'success' && <CheckCircle2 className="h-5 w-5 text-emerald-500" />}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-gray-900">{item.title}</p>
                  {/* the message often repeats the title ("Pizza ×8" under "Pizza ×8 ready") */}
                  {item.message && !item.title.includes(item.message) && (
                    <p className="mt-1 break-words text-sm text-gray-600">{item.message}</p>
                  )}
                  {item.timestamp && (
                    <time dateTime={item.timestamp} className="mt-1 block text-xs text-gray-500">{shortTime(item.timestamp)}</time>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </SheetContent>
  </Sheet>
);
