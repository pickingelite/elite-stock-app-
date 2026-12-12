import {
  BarChart3,
  CheckCircle2,
  CloudOff,
  Globe,
  LogOut,
  Moon,
  RefreshCw,
  ScanBarcode,
  Settings,
  Sun,
  User,
} from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  AppTab,
  AppUser,
  Locale,
  StocktakeSession,
  SyncStatus,
  ThemeMode,
} from '../types/stocktaking';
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
  onToggleLocale,
  onToggleTheme,
  onSelectTab,
  onSignOut,
}: AppHeaderProps) {
  const isOwner = currentUser.role === 'owner';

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
            isOwner ? 'grid-cols-3' : 'grid-cols-1'
          }`}
        >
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

          {isOwner && (
            <>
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
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
