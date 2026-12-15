export type Locale = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark';
export type UserRole = 'owner' | 'supervisor' | 'viewer' | 'counter';
export type AppTab = 'quick-count' | 'comparison' | 'owner';
export type UnknownItemMode = 'skip-name' | 'prompt-name';
export type SessionStatus = 'active' | 'archived';

export type UserLocationMode = 'unrestricted' | 'restricted';

export interface UserPermissions {
  viewQuickCount: boolean;
  viewComparison: boolean;
  viewOwnerDashboard: boolean;
  viewSystemQty: boolean;
  canCountItems: boolean;
  canEditDeleteCounts: boolean;
  canUploadExcel: boolean;
  canReviewComparison: boolean;
  canDeleteComparisonRows: boolean;
  canExportReports: boolean;
  canManageSessions: boolean;
  canCancelSessions: boolean;
  canManageTeam: boolean;
  canManageCatalog: boolean;
}

export interface AppUser {
  id: string;
  name: string;
  role: UserRole;
  pin: string;
  isActive: boolean;
  createdAt: number;
  sessionId?: string;
  locationMode?: UserLocationMode;
  assignedShelves?: string[];
  canUploadExcel?: boolean;
  permissions?: Partial<UserPermissions>;
  email?: string;
  authUid?: string;
  isBootstrappedOwner?: boolean;
  isCloudAccount?: boolean;
}

export interface OwnerInvite {
  inviteId: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  permissions?: Partial<UserPermissions>;
  provisionedUid?: string;
  addedByUid?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface ProductCategory {
  id: string;
  nameAr: string;
  nameEn: string;
  isBuiltin: boolean;
}

export interface CatalogItem {
  id?: string;
  barcode: string;
  gtin14?: string;
  nameAr: string;
  nameEn: string;
  category: string;
  shelf?: string;
  actualCategory?: string;
  actualLocation?: string;
  traxLocation?: string;
  traxCategory?: string;
  bin?: string;
  batchBarcode?: string;
  pn?: string;
  description?: string;
  sn?: string;
  allQty?: number;
  actualQty?: number;
  variance?: number;
  note?: string;
  imageUrl?: string;
  source: 'imported' | 'learned';
  updatedAt: number;
  extraColumns?: Record<string, string | number>;
}

export interface StocktakeSession {
  id: string;
  clientName: string;
  requireExpiryDate: boolean;
  unknownItemMode: UnknownItemMode;
  defaultCategory: string;
  status: SessionStatus;
  createdAt: number;
  finishedAt: number | null;
  expiresAt: number | null;
  ownerId: string;
  createdByName: string;
  systemFileName?: string;
  assignedUserIds?: string[];
  assignedUserNames?: string[];
  userShelfMap?: Record<string, string[]>;
  userFileMap?: Record<string, string>;
  userUploadExcelMap?: Record<string, boolean>;
  completedByUserMap?: Record<string, number>;
  updatedAt?: number;
}

export interface CountedItem {
  id: string;
  sessionId: string;
  storeName?: string;
  barcode: string;
  name: string;
  category: string;
  shelf?: string;
  actualCategory?: string;
  actualLocation?: string;
  traxLocation?: string;
  traxCategory?: string;
  bin?: string;
  pn?: string;
  sn?: string;
  expiryDate: string;
  batchNumber?: string;
  quantity: number;
  countedById: string;
  countedByName: string;
  deviceUid?: string;
  userBreakdown: Record<string, number>;
  imageUrl?: string;
  updatedAt: number;
  extraColumns?: Record<string, string | number>;
}

export interface SystemStockItem {
  barcode: string;
  name: string;
  shelf: string;
  category?: string;
  actualCategory?: string;
  actualLocation?: string;
  traxLocation?: string;
  traxCategory?: string;
  bin?: string;
  batchBarcode?: string;
  pn?: string;
  description?: string;
  sn?: string;
  allQty?: number;
  actualQty?: number;
  variance?: number;
  note?: string;
  systemQty: number;
  imageUrl?: string;
  extraColumns?: Record<string, string | number>;
}

export interface UserSystemStockDataset {
  fileName: string;
  items: SystemStockItem[];
  uploadedAtMs?: number;
}

export interface ComparisonReview {
  rowKey: string;
  sessionId: string;
  matched: boolean;
  matchedByName?: string;
  matchedAt?: number;
  notes: string;
  updatedAt: number;
}

export interface StocktakeNotification {
  id: string;
  sessionId: string;
  storeName: string;
  userId: string;
  userName: string;
  countedRowsCount: number;
  totalUnits: number;
  fileName: string;
  completedAtMs: number;
  readByOwner: boolean;
  submittedByUid?: string;
}

export type ComparisonStatus = 'matched' | 'shortage' | 'surplus' | 'unlisted';

export interface ComparisonRow {
  key: string;
  rowKey?: string;
  sessionId?: string;
  storeName?: string;
  barcode: string;
  name: string;
  category: string;
  shelf: string;
  actualCategory?: string;
  actualLocation?: string;
  traxLocation?: string;
  traxCategory?: string;
  bin?: string;
  pn?: string;
  sn?: string;
  excelActualQty?: number;
  excelVariance?: number;
  excelNote?: string;
  systemQty: number;
  countedQty: number;
  difference: number;
  status: ComparisonStatus;
  userBreakdown: Record<string, number>;
  usersLabel: string;
  matched?: boolean;
  matchedByName?: string;
  matchedAt?: number;
  notes?: string;
  imageUrl?: string;
  updatedAt: number;
}

export type SyncStatus = 'synced' | 'syncing' | 'pending' | 'offline';

export interface OutboxMutation {
  id: string;
  type:
    | 'upsert-item'
    | 'delete-item'
    | 'upsert-session'
    | 'delete-session'
    | 'upsert-system-stock'
    | 'upsert-user-system-stock'
    | 'upsert-comparison-review'
    | 'delete-comparison-review'
    | 'upsert-notification'
    | 'mark-notification-read'
    | 'upsert-catalog'
    | 'delete-catalog'
    | 'upsert-team-account'
    | 'delete-team-account'
    | 'upsert-category'
    | 'delete-category';
  sessionId?: string;
  docId: string;
  payload: unknown;
  createdAt: number;
}
