import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckCheck,
  CheckCircle2,
  CloudOff,
  Globe,
  LogOut,
  Moon,
  RefreshCw,
  ScanBarcode,
  Settings,
  Store,
  Sun,
  User,
  X,
} from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  AppTab,
  AppUser,
  Locale,
  StocktakeNotification,
  StocktakeSession,
  SyncStatus,
  ThemeMode,
} from '../types/stocktaking';
import { resolveUserPermissions } from '../utils/permissions';
import { BrandLogo } from './BrandLogo';

interface AppHeaderProps {
  locale: Locale;
  theme: ThemeMode;
  strings: StocktakingStrings;
  currentUser: AppUser;
  activeTab: AppTab;
  activeSession: StocktakeSession | null;
  isOnline: boolean;
  syncStatus: SyncStatus;
  pendingCount: number;
  notifications?: StocktakeNotification[];
  onMarkNotificationRead?: (notifId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onOpenNotificationSession?: (sessionId: string) => void;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onSelectTab: (tab: AppTab) => void;
  onSignOut: () => void;
}

export function AppHeader({
  locale,
  theme,
  strings,
  currentUser,
  activeTab,
  activeSession,
  isOnline,
  syncStatus,
  pendingCount,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onOpenNotificationSession,
  onToggleLocale,
  onToggleTheme,
  onSelectTab,
  onSignOut,
}: AppHeaderProps) {
  const perms = resolveUserPermissions(currentUser);
  const canViewQuickCount = perms.viewQuickCount;
  const canViewComparison = perms.viewComparison;
  const canViewOwner = perms.viewOwnerDashboard;
  const showNotifications = currentUser.role === 'owner' || perms.viewOwnerDashboard;
  const visibleTabCount =
    (canViewQuickCount ? 1 : 0) + (canViewComparison ? 1 : 0) + (canViewOwner ? 1 : 0);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.readByOwner).length;

  useEffect(() => {
    if (!notifOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notifOpen]);

  const formatTime = (ms: number) => {
    try {
      return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toLocaleTimeString();
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800">
      <div className="max-w-7xl mx-auto px-3 sm:px-6">
        {/* Top Row: Brand, Session Info, Sync, User & Toggles */}
        <div className="min-h-[60px] py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo alt={strings.appName} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white truncate">
                  {strings.appName}
                </h1>
                {activeSession && (
                  <span className="hidden sm:inline-block text-xs font-bold text-[#F75D08] truncate max-w-[200px]">
                    · {activeSession.clientName}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="inline-flex items-center gap-1 font-semibold text-neutral-700 dark:text-neutral-300">
                  <User className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                  <span>{currentUser.name}</span>
                  <span>({strings.roles[currentUser.role]})</span>
                </span>

                <span className="inline-flex items-center gap-1">
                  {!isOnline ? (
                    <>
                      <CloudOff className="w-3 h-3 text-amber-500" aria-hidden="true" />
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {strings.header.offline}
                      </span>
                    </>
                  ) : syncStatus === 'pending' && pendingCount > 0 ? (
                    <>
                      <RefreshCw className="w-3 h-3 text-amber-500" aria-hidden="true" />
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {strings.header.pendingSync(pendingCount)}
                      </span>
                    </>
                  ) : syncStatus === 'syncing' ? (
                    <>
                      <RefreshCw className="w-3 h-3 text-[#F75D08] animate-spin" aria-hidden="true" />
                      <span>{strings.header.syncing}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        {strings.header.synced}
                      </span>
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {showNotifications && (
              <div ref={notifContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label={strings.header.notificationsTitle}
                  title={strings.header.notificationsTitle}
                  className={`relative min-h-[40px] min-w-[40px] px-2.5 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                    unreadCount > 0
                      ? 'border-[#F75D08] bg-amber-50 dark:bg-amber-950/40 text-[#F75D08]'
                      : 'border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:border-[#F75D08]'
                  }`}
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="ms-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F75D08] text-white text-[10px] font-extrabold font-mono inline-flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute end-0 mt-2 w-[310px] sm:w-[360px] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl z-50 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-neutral-50 dark:bg-neutral-950">
                      <span className="text-xs font-extrabold text-neutral-900 dark:text-white">
                        {strings.header.notificationsTitle}
                      </span>
                      <div className="flex items-center gap-2">
                        {unreadCount > 0 && onMarkAllNotificationsRead && (
                          <button
                            type="button"
                            onClick={onMarkAllNotificationsRead}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F75D08] hover:underline cursor-pointer"
                          >
                            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{strings.header.markAllRead}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNotifOpen(false)}
                          aria-label="Close"
                          className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-center text-xs text-neutral-500">
                          {strings.header.noNotifications}
                        </p>
                      ) : (
                        notifications.slice(0, 30).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (!n.readByOwner) onMarkNotificationRead?.(n.id);
                              onOpenNotificationSession?.(n.sessionId);
                              setNotifOpen(false);
                            }}
                            className={`w-full text-start p-3 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/60 cursor-pointer space-y-1 ${
                              !n.readByOwner
                                ? 'bg-amber-50/70 dark:bg-amber-950/25'
                                : 'bg-white dark:bg-neutral-900'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-extrabold text-neutral-900 dark:text-white leading-snug">
                                {strings.header.completedBannerText(n.userName, n.storeName)}
                              </p>
                              {!n.readByOwner && (
                                <span className="w-2 h-2 rounded-full bg-[#F75D08] shrink-0 mt-1" />
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                              <span className="inline-flex items-center gap-1">
                                <Store className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                                {n.storeName}
                              </span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                {locale === 'ar'
                                  ? `${n.countedRowsCount} صنف · ${n.totalUnits} وحدة`
                                  : `${n.countedRowsCount} items · ${n.totalUnits} units`}
                              </span>
                              <span>·</span>
                              <span>{formatTime(n.completedAtMs)}</span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onToggleLocale}
              aria-label={strings.langToggleAria}
              className="min-h-[40px] px-2.5 sm:px-3 inline-flex items-center justify-center gap-1 text-xs font-bold rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-800 dark:text-neutral-100 hover:border-[#F75D08] transition-colors cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
              <span>{strings.langToggle}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? strings.themeToLight : strings.themeToDark}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:border-[#F75D08] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              aria-label={strings.header.signOut}
              title={strings.header.signOut}
              className="min-h-[40px] px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:border-rose-500 hover:text-rose-600 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{strings.header.switchUser}</span>
            </button>
          </div>
        </div>

        {/* Active Session Mobile Strip */}
        {activeSession && (
          <div className="sm:hidden pb-2 text-xs font-bold text-[#F75D08] flex items-center justify-between gap-2">
            <span className="truncate">
              {strings.header.activeSession}: {activeSession.clientName}
            </span>
            {activeSession.status === 'archived' && (
              <span className="text-[11px] text-amber-600 dark:text-amber-400 shrink-0">
                {strings.header.archivedBadge}
              </span>
            )}
          </div>
        )}

        {/* Navigation Tabs */}
        <nav
          aria-label="Application Tabs"
          className={`grid gap-2 pb-2.5 pt-1 border-t border-neutral-100 dark:border-neutral-800/80 ${
            visibleTabCount >= 3
              ? 'grid-cols-3'
              : visibleTabCount === 2
                ? 'grid-cols-2'
                : 'grid-cols-1'
          }`}
        >
          {canViewQuickCount && (
            <button
              type="button"
              onClick={() => onSelectTab('quick-count')}
              aria-current={activeTab === 'quick-count' ? 'page' : undefined}
              className={`min-h-[42px] px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'quick-count'
                  ? 'bg-[#F75D08] text-white border-[#F75D08] shadow-xs'
                  : 'bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-[#F75D08]'
              }`}
            >
              <ScanBarcode className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{strings.tabs.quickCount}</span>
            </button>
          )}

          {canViewComparison && (
            <button
              type="button"
              onClick={() => onSelectTab('comparison')}
              aria-current={activeTab === 'comparison' ? 'page' : undefined}
              className={`min-h-[42px] px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'comparison'
                  ? 'bg-[#F75D08] text-white border-[#F75D08] shadow-xs'
                  : 'bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-[#F75D08]'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{strings.tabs.comparison}</span>
            </button>
          )}

          {canViewOwner && (
            <button
              type="button"
              onClick={() => onSelectTab('owner')}
              aria-current={activeTab === 'owner' ? 'page' : undefined}
              className={`min-h-[42px] px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'owner'
                  ? 'bg-[#F75D08] text-white border-[#F75D08] shadow-xs'
                  : 'bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-[#F75D08]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{strings.tabs.ownerDashboard}</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
