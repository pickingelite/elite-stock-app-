export type Locale = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark';
export type UserRole = 'owner' | 'counter';
export type AppTab = 'quick-count' | 'comparison' | 'owner';
export type UnknownItemMode = 'skip-name' | 'prompt-name';
export type SessionStatus = 'active' | 'archived';

export interface AppUser {
  id: string;
  name: string;
  role: UserRole;
  pin: string;
  isActive: boolean;
  createdAt: number;
  sessionId?: string;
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
  barcode: string;
  gtin14?: string;
  nameAr: string;
  nameEn: string;
  category: string;
  shelf?: string;
  source: 'imported' | 'learned';
  updatedAt: number;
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
  expiryDate: string;
  batchNumber?: string;
  quantity: number;
  countedById: string;
  countedByName: string;
  deviceUid?: string;
  userBreakdown: Record<string, number>;
  updatedAt: number;
}

export interface SystemStockItem {
  barcode: string;
  name: string;
  shelf: string;
  category?: string;
  systemQty: number;
}

export type ComparisonStatus = 'matched' | 'shortage' | 'surplus' | 'unlisted';

export interface ComparisonRow {
  key: string;
  sessionId?: string;
  storeName?: string;
  barcode: string;
  name: string;
  category: string;
  shelf: string;
  systemQty: number;
  countedQty: number;
  difference: number;
  status: ComparisonStatus;
  userBreakdown: Record<string, number>;
  usersLabel: string;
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
