import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Mail,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Tag,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { getCategoryLabel } from '../data/categories';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  AppUser,
  CatalogItem,
  CountedItem,
  Locale,
  OwnerInvite,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
  UnknownItemMode,
  UserRole,
} from '../types/stocktaking';
import {
  bulkUpdateCatalogShelf,
  getAllCatalogItems,
  updateCatalogItemShelf,
  upsertCatalogItems,
} from '../utils/catalogDb';
import { searchCatalogInMemory } from '../utils/catalogSearch';
import {
  downloadSampleSystemStockExcel,
  exportCatalogExcel,
  exportQuickCountExcel,
  parseCatalogExcel,
  parseSystemStockExcel,
} from '../utils/excelData';
import {
  provisionEmailPasswordAccount,
  sendResetPassword,
} from '../utils/firebase';

interface OwnerDashboardProps {
  locale: Locale;
  strings: StocktakingStrings;
  currentUser: AppUser;
  sessions: StocktakeSession[];
  activeSession: StocktakeSession | null;
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
  teamAccounts: AppUser[];
  ownerInvites: OwnerInvite[];
  categories: ProductCategory[];
  onCreateSession: (payload: {
    clientName: string;
    requireExpiryDate: boolean;
    unknownItemMode: UnknownItemMode;
    defaultCategory: string;
  }) => void;
  onSelectSession: (sessionId: string) => void;
  onArchiveSession: (session: StocktakeSession) => void;
  onReopenSession: (session: StocktakeSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onUploadSystemStock: (items: SystemStockItem[], fileName: string) => void;
  onClearSystemStock: () => void;
  onSaveTeamAccount: (account: AppUser) => void;
  onDeleteTeamAccount: (accountId: string) => void;
  onSaveInvite: (invite: {
    email: string;
    displayName: string;
    role: UserRole;
    isActive: boolean;
  }) => Promise<void>;
  onDeleteInvite: (inviteId: string) => Promise<void>;
  onSyncCatalogItems: (items: CatalogItem[]) => void;
  onSaveCategory: (category: ProductCategory) => void;
  onDeleteCategory: (categoryId: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

type OwnerSubTab = 'sessions' | 'team' | 'catalog' | 'categories';

export function OwnerDashboard({
  locale,
  strings,
  sessions,
  activeSession,
  countedItems,
  systemStock,
  systemFileName,
  teamAccounts,
  ownerInvites,
  categories,
  onCreateSession,
  onSelectSession,
  onArchiveSession,
  onReopenSession,
  onDeleteSession,
  onUploadSystemStock,
  onClearSystemStock,
  onSaveTeamAccount,
  onDeleteTeamAccount,
  onSaveInvite,
  onDeleteInvite,
  onSyncCatalogItems,
  onSaveCategory,
  onDeleteCategory,
  onNotify,
}: OwnerDashboardProps) {
  const ow = strings.owner;
  const [subTab, setSubTab] = useState<OwnerSubTab>('sessions');

  // Sessions state
  const [clientName, setClientName] = useState('');
  const [requireExpiry, setRequireExpiry] = useState(false);
  const [unknownMode, setUnknownMode] = useState<UnknownItemMode>('skip-name');
  const [defaultCategory, setDefaultCategory] = useState('other');
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);
  const preStockInputRef = useRef<HTMLInputElement | null>(null);

  // Team PIN accounts state
  const [memberName, setMemberName] = useState('');
  const [memberPin, setMemberPin] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('counter');

  // Owner Invites state (with Password Eye toggle + Password Reset!)
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('owner');
  const [invitePassword, setInvitePassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);

  // Catalog state
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedBarcodes, setSelectedBarcodes] = useState<string[]>([]);
  const [bulkShelf, setBulkShelf] = useState('');
  const [newSkuBarcode, setNewSkuBarcode] = useState('');
  const [newSkuNameAr, setNewSkuNameAr] = useState('');
  const [newSkuNameEn, setNewSkuNameEn] = useState('');
  const [newSkuShelf, setNewSkuShelf] = useState('');
  const [newSkuCategory, setNewSkuCategory] = useState('other');
  const catalogUploadRef = useRef<HTMLInputElement | null>(null);

  // Categories state
  const [catNameAr, setCatNameAr] = useState('');
  const [catNameEn, setCatNameEn] = useState('');

  const refreshLocalCatalog = async () => {
    const all = await getAllCatalogItems();
    setCatalogItems(all);
  };

  useEffect(() => {
    if (subTab === 'catalog') {
      void refreshLocalCatalog();
    }
  }, [subTab]);

  const filteredCatalog = useMemo(
    () => searchCatalogInMemory(catalogItems, catalogSearch, 100),
    [catalogItems, catalogSearch]
  );

  const activeSessions = useMemo(
    () => sessions.filter((s) => s.status === 'active'),
    [sessions]
  );
  const archivedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'archived'),
    [sessions]
  );

  const handleCreateSessionSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) return;
    onCreateSession({
      clientName: clientName.trim(),
      requireExpiryDate: requireExpiry,
      unknownItemMode: unknownMode,
      defaultCategory,
    });
    setClientName('');
  };

  const handleUploadPreStock = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على بيانات صالحة.' : 'No valid rows found.',
          'error'
        );
        return;
      }
      onUploadSystemStock(items, file.name);
      onNotify(ow.preStockLoadedStatus(items.length, file.name), 'success');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Could not read Excel file.',
        'error'
      );
    }
  };

  const handleAddTeamMember = (e: FormEvent) => {
    e.preventDefault();
    if (!memberName.trim() || !memberPin.trim()) return;
    onSaveTeamAccount({
      id: `team_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: memberName.trim(),
      pin: memberPin.trim(),
      role: memberRole,
      isActive: true,
      createdAt: Date.now(),
    });
    setMemberName('');
    setMemberPin('');
  };

  const handleAddInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    try {
      await onSaveInvite({
        email: cleanEmail,
        displayName: inviteName.trim() || cleanEmail.split('@')[0],
        role: inviteRole,
        isActive: true,
      });
      if (invitePassword.length >= 6) {
        try {
          await provisionEmailPasswordAccount(
            cleanEmail,
            invitePassword,
            inviteName.trim() || undefined
          );
        } catch {
          // Account may already exist in Auth; invite document is still saved
        }
      }
      onNotify(
        locale === 'ar' ? `تمت إضافة/تحديث ${cleanEmail}` : `Saved invite for ${cleanEmail}`,
        'success'
      );
      setInviteEmail('');
      setInviteName('');
      setInvitePassword('');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر حفظ الدعوة.' : 'Failed to save invite.',
        'error'
      );
    }
  };

  const handleSendInviteReset = async (email: string) => {
    try {
      await sendResetPassword(email);
      onNotify(strings.login.resetSentMsg(email), 'success');
    } catch {
      onNotify(strings.login.resetErrorMsg, 'error');
    }
  };

  const handleImportCatalog = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseCatalogExcel(file);
      if (parsed.length === 0) {
        onNotify(
          locale === 'ar' ? 'لم يتم العثور على أصناف صالحة.' : 'No valid catalog items.',
          'error'
        );
        return;
      }
      await upsertCatalogItems(parsed);
      onSyncCatalogItems(parsed);
      await refreshLocalCatalog();
      onNotify(
        locale === 'ar'
          ? `تم استيراد ${parsed.length} صنف إلى الكتالوج.`
          : `Imported ${parsed.length} SKUs to catalog.`,
        'success'
      );
    } catch {
      onNotify(locale === 'ar' ? 'تعذر قراءة ملف الكتالوج.' : 'Failed to import catalog.', 'error');
    }
  };

  const handleApplyBulkShelf = async () => {
    if (selectedBarcodes.length === 0) return;
    await bulkUpdateCatalogShelf(selectedBarcodes, bulkShelf);
    const updated = catalogItems
      .filter((i) => selectedBarcodes.includes(i.barcode))
      .map((i) => ({ ...i, shelf: bulkShelf.trim(), updatedAt: Date.now() }));
    onSyncCatalogItems(updated);
    await refreshLocalCatalog();
    setSelectedBarcodes([]);
    setBulkShelf('');
    onNotify(
      locale === 'ar' ? 'تم تحديث الرف للأصناف المحددة.' : 'Updated shelf for selected SKUs.',
      'success'
    );
  };

  const handleSingleShelfSave = async (item: CatalogItem, shelf: string) => {
    await updateCatalogItemShelf(item.barcode, shelf);
    onSyncCatalogItems([{ ...item, shelf: shelf.trim(), updatedAt: Date.now() }]);
    await refreshLocalCatalog();
  };

  const handleAddSingleSku = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSkuBarcode.trim() || (!newSkuNameAr.trim() && !newSkuNameEn.trim())) return;
    const item: CatalogItem = {
      barcode: newSkuBarcode.trim(),
      nameAr: newSkuNameAr.trim() || newSkuNameEn.trim(),
      nameEn: newSkuNameEn.trim() || newSkuNameAr.trim(),
      shelf: newSkuShelf.trim(),
      category: newSkuCategory || 'other',
      source: 'imported',
      updatedAt: Date.now(),
    };
    await upsertCatalogItems([item]);
    onSyncCatalogItems([item]);
    await refreshLocalCatalog();
    setNewSkuBarcode('');
    setNewSkuNameAr('');
    setNewSkuNameEn('');
    setNewSkuShelf('');
    onNotify(locale === 'ar' ? 'تم حفظ الصنف في الكتالوج.' : 'Saved catalog SKU.', 'success');
  };

  const handleAddCategorySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!catNameAr.trim() || !catNameEn.trim()) return;
    onSaveCategory({
      id: `cat_${Date.now().toString(36)}`,
      nameAr: catNameAr.trim(),
      nameEn: catNameEn.trim(),
      isBuiltin: false,
    });
    setCatNameAr('');
    setCatNameEn('');
  };

  return (
    <div className="space-y-5">
      {/* Owner Sub-Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(
          [
            { id: 'sessions', label: ow.sessionsTab, icon: Layers },
            { id: 'team', label: ow.teamTab, icon: Users },
            { id: 'catalog', label: ow.catalogTab, icon: FileSpreadsheet },
            { id: 'categories', label: ow.categoriesTab, icon: Tag },
          ] as Array<{ id: OwnerSubTab; label: string; icon: typeof Layers }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold rounded-xl border transition-colors cursor-pointer ${
                active
                  ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                  : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-[#F75D08]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-tab 1: Sessions & Pre-Stocktake Excel */}
      {subTab === 'sessions' && (
        <div className="space-y-5">
          {/* Upload Pre-Stocktake Excel for Active Session */}
          {activeSession && (
            <section className="rounded-2xl border border-amber-300/80 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 p-4 sm:p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-[#F75D08]" />
                    <span>{ow.preStockSectionTitle}</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">
                    {ow.preStockSectionDesc}
                  </p>
                  <p
                    className={`text-xs font-bold pt-0.5 ${
                      systemStock.length > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-neutral-500'
                    }`}
                  >
                    {systemStock.length > 0
                      ? ow.preStockLoadedStatus(systemStock.length, systemFileName)
                      : ow.preStockNoneStatus}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    ref={preStockInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleUploadPreStock}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => preStockInputRef.current?.click()}
                    className="min-h-[44px] px-4 inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{ow.uploadPreStockExcelBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      downloadSampleSystemStockExcel(locale, activeSession?.clientName || '')
                    }
                    className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#F75D08]" />
                    <span>{ow.downloadSampleExcelBtn}</span>
                  </button>

                  {systemStock.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearSystemStock}
                      className="min-h-[44px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-xl border border-rose-300 text-rose-600 bg-white dark:bg-neutral-900 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>{ow.clearPreStockBtn}</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Create Session Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-extrabold">{ow.createSessionTitle}</h3>
            <form onSubmit={handleCreateSessionSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {ow.clientNameLabel}
                  </label>
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder={ow.clientNamePlaceholder}
                    required
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {ow.defaultCategoryLabel}
                  </label>
                  <select
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {locale === 'ar' ? cat.nameAr : cat.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireExpiry}
                    onChange={(e) => setRequireExpiry(e.target.checked)}
                    className="w-4 h-4 accent-[#F75D08]"
                  />
                  <span className="text-xs sm:text-sm font-bold">{ow.requireExpiryLabel}</span>
                </label>

                <div className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                  <p className="text-xs font-bold">{ow.unknownModeLabel}</p>
                  <div className="flex flex-col gap-1 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={unknownMode === 'skip-name'}
                        onChange={() => setUnknownMode('skip-name')}
                        className="accent-[#F75D08]"
                      />
                      <span>{ow.unknownModeSkip}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={unknownMode === 'prompt-name'}
                        onChange={() => setUnknownMode('prompt-name')}
                        className="accent-[#F75D08]"
                      />
                      <span>{ow.unknownModePrompt}</span>
                    </label>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="min-h-[46px] px-5 inline-flex items-center gap-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white text-sm font-extrabold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{ow.createSessionBtn}</span>
              </button>
            </form>
          </section>

          {/* Active & Archived Sessions */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-extrabold">{ow.activeSessionsTitle}</h3>
            <div className="space-y-2.5">
              {activeSessions.map((sess) => {
                const isCurrent = activeSession?.id === sess.id;
                return (
                  <div
                    key={sess.id}
                    className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isCurrent
                        ? 'border-[#F75D08] bg-[#F75D08]/5'
                        : 'border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm sm:text-base">
                          {sess.clientName}
                        </span>
                        {isCurrent && (
                          <span className="text-xs font-extrabold text-[#F75D08]">
                            · {ow.activeNowBadge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-neutral-500">
                        {getCategoryLabel(sess.defaultCategory, categories, locale)}
                        {sess.systemFileName ? ` · ${sess.systemFileName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => onSelectSession(sess.id)}
                          className="min-h-[38px] px-3 text-xs font-bold rounded-lg bg-[#F75D08] text-white cursor-pointer"
                        >
                          {ow.selectActiveBtn}
                        </button>
                      )}
                      {isCurrent && countedItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            exportQuickCountExcel({
                              storeName: sess.clientName,
                              items: countedItems,
                              systemStock,
                              categories,
                              locale,
                            })
                          }
                          className="min-h-[38px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg bg-emerald-600 text-white cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{ow.exportSessionExcelBtn}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onArchiveSession(sess)}
                        className="min-h-[38px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>{ow.finishArchiveBtn}</span>
                      </button>

                      {confirmDeleteSessionId === sess.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteSession(sess.id);
                              setConfirmDeleteSessionId(null);
                            }}
                            className="min-h-[38px] px-2.5 text-xs font-bold rounded-lg bg-rose-600 text-white cursor-pointer"
                          >
                            {ow.confirmDeleteAction}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSessionId(null)}
                            className="min-h-[38px] px-2.5 text-xs rounded-lg border cursor-pointer"
                          >
                            {ow.cancelAction}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSessionId(sess.id)}
                          className="min-h-[38px] px-2.5 text-xs font-bold rounded-lg border border-rose-200 text-rose-600 cursor-pointer"
                        >
                          {ow.deleteSessionBtn}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {archivedSessions.length > 0 && (
              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <h4 className="text-sm font-extrabold text-neutral-600 dark:text-neutral-400">
                  {ow.archivedSessionsTitle}
                </h4>
                {archivedSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="font-bold text-sm">{sess.clientName}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectSession(sess.id)}
                        className="min-h-[36px] px-3 text-xs font-bold rounded-lg border cursor-pointer"
                      >
                        {ow.selectActiveBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => onReopenSession(sess)}
                        className="min-h-[36px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg bg-neutral-900 text-white cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{ow.reopenBtn}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 2: Team Accounts & Owner Invites (with Eye Icon + Reset Password) */}
      {subTab === 'team' && (
        <div className="space-y-5">
          {/* PIN Team Accounts */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold">{ow.teamPinTitle}</h3>
              <p className="text-xs text-neutral-500">{ow.teamPinSubtitle}</p>
            </div>

            <form onSubmit={handleAddTeamMember} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder={ow.memberNamePlaceholder}
                required
                className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
              />
              <input
                type="text"
                dir="ltr"
                value={memberPin}
                onChange={(e) => setMemberPin(e.target.value)}
                placeholder={ow.memberPinPlaceholder}
                required
                className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm font-mono"
              />
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as UserRole)}
                className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
              >
                <option value="counter">{strings.roles.counter}</option>
                <option value="owner">{strings.roles.owner}</option>
              </select>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-[#F75D08] text-white font-bold text-sm cursor-pointer"
              >
                {ow.addMemberBtn}
              </button>
            </form>

            <div className="space-y-2">
              {teamAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-sm">{acc.name}</span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">
                      PIN: {acc.pin}
                    </span>
                    <span className="text-xs font-semibold text-[#F75D08]">
                      {strings.roles[acc.role]}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveTeamAccount({ ...acc, isActive: !acc.isActive })}
                      className={`min-h-[34px] px-3 text-xs font-bold rounded-lg border cursor-pointer ${
                        acc.isActive
                          ? 'border-emerald-300 text-emerald-700 dark:text-emerald-400'
                          : 'border-neutral-300 text-neutral-500'
                      }`}
                    >
                      {acc.isActive ? (locale === 'ar' ? 'نشط' : 'Active') : locale === 'ar' ? 'معطّل' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTeamAccount(acc.id)}
                      className="w-9 h-9 rounded-lg border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Email Invites + Password Eye Toggle + Reset Password */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#F75D08]" />
                <span>{ow.invitesTitle}</span>
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">{ow.invitesSubtitle}</p>
            </div>

            <form onSubmit={handleAddInviteSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{ow.inviteEmailLabel}</label>
                <input
                  type="email"
                  dir="ltr"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder={ow.inviteEmailPlaceholder}
                  required
                  className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{ow.inviteNameLabel}</label>
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder={ow.inviteNamePlaceholder}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{ow.invitePasswordLabel}</label>
                <div className="relative">
                  <input
                    type={showInvitePassword ? 'text' : 'password'}
                    dir="ltr"
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    placeholder={ow.invitePasswordPlaceholder}
                    className="w-full min-h-[44px] ps-3 pe-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowInvitePassword((v) => !v)}
                    aria-label={
                      showInvitePassword
                        ? strings.login.hidePasswordAria
                        : strings.login.showPasswordAria
                    }
                    className="absolute inset-y-0 end-1 my-auto w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  >
                    {showInvitePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{ow.memberRoleLabel}</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                >
                  <option value="owner">{strings.roles.owner}</option>
                  <option value="counter">{strings.roles.counter}</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 font-extrabold text-sm cursor-pointer"
                >
                  {ow.addInviteBtn}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {ownerInvites.map((inv) => (
                <div
                  key={inv.inviteId}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <span>{inv.displayName}</span>
                      <span className="text-xs text-[#F75D08]">
                        ({strings.roles[inv.role]})
                      </span>
                    </div>
                    <p className="text-xs font-mono text-neutral-500 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5" />
                      {inv.email}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSendInviteReset(inv.email)}
                      className="min-h-[36px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08] cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#F75D08]" />
                      <span>{ow.sendPasswordResetBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteInvite(inv.inviteId)}
                      className="w-9 h-9 rounded-lg border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Sub-tab 3: Shared Catalog & Bulk Shelves */}
      {subTab === 'catalog' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold">{ow.catalogTitle}</h3>
                <p className="text-xs text-neutral-500">{ow.catalogSubtitle}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={catalogUploadRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportCatalog}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => catalogUploadRef.current?.click()}
                  className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl bg-neutral-900 text-white cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{ow.importCatalogBtn}</span>
                </button>
                <button
                  type="button"
                  disabled={catalogItems.length === 0}
                  onClick={() => exportCatalogExcel(catalogItems, locale)}
                  className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl bg-emerald-600 text-white disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{ow.exportCatalogBtn}</span>
                </button>
              </div>
            </div>

            {/* Add single SKU */}
            <form onSubmit={handleAddSingleSku} className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <input
                type="text"
                dir="ltr"
                value={newSkuBarcode}
                onChange={(e) => setNewSkuBarcode(e.target.value)}
                placeholder={strings.comparison.columns.barcode}
                required
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-mono"
              />
              <input
                type="text"
                value={newSkuNameAr}
                onChange={(e) => setNewSkuNameAr(e.target.value)}
                placeholder={ow.catNameArLabel}
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <input
                type="text"
                value={newSkuNameEn}
                onChange={(e) => setNewSkuNameEn(e.target.value)}
                placeholder={ow.catNameEnLabel}
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <input
                type="text"
                value={newSkuShelf}
                onChange={(e) => setNewSkuShelf(e.target.value)}
                placeholder={strings.quickCount.shelfLabel}
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <select
                value={newSkuCategory}
                onChange={(e) => setNewSkuCategory(e.target.value)}
                className="min-h-[40px] px-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {locale === 'ar' ? cat.nameAr : cat.nameEn}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-[40px] px-3 rounded-xl bg-[#F75D08] text-white text-xs font-bold cursor-pointer"
              >
                {ow.addCatalogItemTitle.split(' ')[0]}
              </button>
            </form>

            {/* Search & Bulk Shelf Bar */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder={ow.catalogSearchPlaceholder}
                  className="w-full min-h-[42px] ps-9 pe-3 rounded-xl border border-neutral-200 dark:border-neutral-700 text-sm"
                />
              </div>

              {selectedBarcodes.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#F75D08]">
                    {ow.selectedCount(selectedBarcodes.length)}
                  </span>
                  <input
                    type="text"
                    value={bulkShelf}
                    onChange={(e) => setBulkShelf(e.target.value)}
                    placeholder={ow.bulkShelfPlaceholder}
                    className="min-h-[42px] px-3 rounded-xl border border-neutral-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleApplyBulkShelf}
                    className="min-h-[42px] px-3 rounded-xl bg-[#F75D08] text-white text-xs font-bold cursor-pointer"
                  >
                    {ow.applyBulkShelfBtn}
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {filteredCatalog.map((item) => {
                const checked = selectedBarcodes.includes(item.barcode);
                return (
                  <div
                    key={item.barcode}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedBarcodes((prev) =>
                            e.target.checked
                              ? [...prev, item.barcode]
                              : prev.filter((b) => b !== item.barcode)
                          );
                        }}
                        className="w-4 h-4 accent-[#F75D08]"
                      />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate">
                          {locale === 'ar' ? item.nameAr || item.nameEn : item.nameEn || item.nameAr}
                        </p>
                        <p className="text-[11px] font-mono text-neutral-500">
                          {item.barcode} · {getCategoryLabel(item.category, categories, locale)}
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#F75D08]" />
                      <input
                        type="text"
                        defaultValue={item.shelf || ''}
                        placeholder={strings.quickCount.shelfLabel}
                        onBlur={(e) => {
                          if (e.target.value.trim() !== (item.shelf || '').trim()) {
                            void handleSingleShelfSave(item, e.target.value);
                          }
                        }}
                        className="w-28 min-h-[34px] px-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-bold"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Sub-tab 4: Categories */}
      {subTab === 'categories' && (
        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
          <h3 className="text-base font-extrabold">{ow.categoriesTitle}</h3>
          <form onSubmit={handleAddCategorySubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={catNameAr}
              onChange={(e) => setCatNameAr(e.target.value)}
              placeholder={ow.catNameArLabel}
              required
              className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm"
            />
            <input
              type="text"
              value={catNameEn}
              onChange={(e) => setCatNameEn(e.target.value)}
              placeholder={ow.catNameEnLabel}
              required
              className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-[#F75D08] text-white font-bold text-sm cursor-pointer"
            >
              {ow.addCategoryBtn}
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex items-center justify-between gap-2"
              >
                <div className="text-sm font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#F75D08]" />
                  <span>
                    {cat.nameAr} / {cat.nameEn}
                  </span>
                </div>
                {!cat.isBuiltin && (
                  <button
                    type="button"
                    onClick={() => onDeleteCategory(cat.id)}
                    className="w-8 h-8 rounded-lg border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
