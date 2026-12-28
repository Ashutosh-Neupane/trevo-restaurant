import { Button } from '@trevo/ui';
import { useState, useEffect, useRef } from 'react';
import { t } from '../i18n';
import { Link, useLocation } from 'react-router-dom';
import {
  Command,
  Search,
  ChevronDown,
  Monitor,
  LogOut,
  RefreshCw,
  Lock,
} from 'lucide-react';
import {
  Input, Avatar, AvatarFallback, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from '@trevo/ui';
import { useRootStore } from '../store/root-store';
import { usePOSStore } from '../store/pos-store';
import type { RootState } from '../store/root-store';
import { derivePOSCapabilities, logout } from '@trevo/core';
import { TrevoLogo } from '@trevo/ui';
import { showToast } from '@trevo/ui';
import NotificationsBell from './NotificationsBell';

const Header = () => {
  const user = useRootStore((state: RootState) => state.user);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const { searchQuery, setSearchQuery, setShowVoluntaryClosing, posProfile } = usePOSStore();
  const canBill = derivePOSCapabilities(user, posProfile).canSettlePayment;
  const { orderSearchQuery, setOrderSearchQuery } = useRootStore();
  const [orderSearchInput, setOrderSearchInput] = useState(orderSearchQuery);

  // Determine placeholder and handlers based on route
  let searchPlaceholder = t('header.search_placeholder_default');
  let searchValue: string | undefined = undefined;
  let searchOnChange: ((e: React.ChangeEvent<HTMLInputElement>) => void) | undefined = undefined;
  if (location.pathname === '/orders') {
    searchPlaceholder = t('header.search_placeholder_orders');
    searchValue = orderSearchInput;
    searchOnChange = (e) => setOrderSearchInput(e.target.value);
  } else if (location.pathname === '/reservations') {
    searchPlaceholder = 'Search reservations by customer, table...';
    searchValue = searchQuery;
    searchOnChange = (e) => setSearchQuery(e.target.value);
  } else if (location.pathname === '/tables' || location.pathname === '/table') {
    searchPlaceholder = t('header.search_placeholder_tables');
    searchValue = searchQuery;
    searchOnChange = (e) => setSearchQuery(e.target.value);
  } else if (location.pathname === '/pos') {
    searchPlaceholder = t('header.search_placeholder_menu');
    searchValue = searchQuery;
    searchOnChange = (e) => setSearchQuery(e.target.value);
  }

  // A search belongs to its page: leaving the tables (or menu) page clears it, so it never filters the next one.
  useEffect(() => {
    setSearchQuery('');
  }, [location.pathname, setSearchQuery]);

  // Debounce order search
  useEffect(() => {
    if (location.pathname !== '/orders') return;
    const handler = setTimeout(() => {
      setOrderSearchQuery(orderSearchInput);
    }, 300);
    return () => clearTimeout(handler);
  }, [orderSearchInput, setOrderSearchQuery, location.pathname]);

  // Keep input in sync with store (if cleared elsewhere)
  useEffect(() => {
    if (location.pathname === '/orders') {
      setOrderSearchInput(orderSearchQuery);
    }
  }, [location.pathname, orderSearchQuery]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleLogout = async () => {
    try {
      await logout();
      window.location.href = '/login?redirect-to=%2Fpos';
    } catch {
      showToast.error(t('errors.failed_logout'));
    }
  };

  const handleClearCache = () => {
    // Clear all local storage
    localStorage.clear();
    // Clear all session storage
    sessionStorage.clear();
    // Reload the page
    window.location.reload();
  };

  const initials = (user?.full_name || user?.name || 'U')
    .split(/\s+/)
    .map((w: string) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <header className="shrink-0 border-b border-gray-200 bg-white">
      <div className="flex h-14 items-center gap-3 px-3 lg:h-16 lg:px-5">
        <Link to="/dashboard" aria-label="Trevo home" className="flex h-11 min-w-11 items-center lg:hidden">
          <TrevoLogo markOnly />
        </Link>

        {location.pathname !== '/dashboard' ? (
          <div className="relative flex min-w-0 max-w-xl flex-1 items-center">
            <Search className="pointer-events-none absolute start-3 h-4 w-4 text-gray-400" />
            <Input
              ref={searchInputRef}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-10 [@media(pointer:coarse)]:h-11 rounded-lg border-gray-200 bg-gray-50 ps-9 pe-3 text-sm md:pe-14 shadow-none hover:bg-gray-100 focus-visible:bg-white"
              value={searchValue}
              onChange={searchOnChange}
            />
            <kbd className="pointer-events-none absolute end-3 hidden items-center gap-1 rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-gray-500 lg:flex">
              <Command className="h-3 w-3" />K
            </kbd>
          </div>
        ) : (
          <h1 className="text-heading hidden text-gray-900 lg:block">{t('footer.dashboard')}</h1>
        )}
        {/* On the dashboard there is no search box: the spacer keeps the bell and the user menu on the right. */}
        <div className={location.pathname === '/dashboard' ? 'flex-1' : 'hidden flex-1 sm:block'} />

        <div className="flex items-center gap-1 lg:gap-2">
          <NotificationsBell />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="auto"
                type="button"
                aria-label="User menu"
                className="h-11 min-w-11 gap-2 px-1.5 lg:px-2"
              >
                <Avatar className="h-8 w-8">
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
                <span className="hidden max-w-[10rem] truncate text-sm font-medium text-gray-800 lg:inline">
                  {user?.full_name || 'User'}
                </span>
                <ChevronDown className="hidden h-4 w-4 text-gray-400 lg:block" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="normal-case">
                <p className="text-sm font-medium text-gray-900">{user?.full_name || 'User'}</p>
                <p className="text-xs font-normal text-gray-500">{user?.name || ''}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {canBill && (
                <DropdownMenuItem onSelect={() => setShowVoluntaryClosing(true)}>
                  <Lock />
                  {t('header.close_shift')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => (window.location.href = '/trevo/dashboard')}>
                <Monitor />
                Switch to Dashboard
              </DropdownMenuItem>
              {/* Everyday work never needs Desk; only system administrators see the link. */}
              {user?.roles?.includes('System Manager') && (
                <DropdownMenuItem onSelect={() => window.open('/app', '_blank', 'noopener,noreferrer')}>
                  <Monitor />
                  Frappe Desk
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={handleClearCache}>
                <RefreshCw />
                {t('header.clear_cache')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => void handleLogout()}>
                <LogOut />
                {t('header.logout')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
};

export default Header;
