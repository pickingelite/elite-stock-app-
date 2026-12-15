import { AppUser, UserPermissions, UserRole } from '../types/stocktaking';

export type PermissionKey = keyof UserPermissions;

export const PERMISSION_KEYS: PermissionKey[] = [
  'viewQuickCount',
  'viewComparison',
  'viewOwnerDashboard',
  'viewSystemQty',
  'canCountItems',
  'canEditDeleteCounts',
  'canUploadExcel',
  'canReviewComparison',
  'canDeleteComparisonRows',
  'canExportReports',
  'canManageSessions',
  'canCancelSessions',
  'canManageTeam',
  'canManageCatalog',
];

export const VIEW_PERMISSION_KEYS: PermissionKey[] = [
  'viewQuickCount',
  'viewComparison',
  'viewOwnerDashboard',
  'viewSystemQty',
];

export const ACTION_PERMISSION_KEYS: PermissionKey[] = [
  'canCountItems',
  'canEditDeleteCounts',
  'canUploadExcel',
  'canReviewComparison',
  'canDeleteComparisonRows',
  'canExportReports',
  'canManageSessions',
  'canCancelSessions',
  'canManageTeam',
  'canManageCatalog',
];

export function getDefaultPermissionsForRole(role: UserRole): UserPermissions {
  switch (role) {
    case 'owner':
      return {
        viewQuickCount: true,
        viewComparison: true,
        viewOwnerDashboard: true,
        viewSystemQty: true,
        canCountItems: true,
        canEditDeleteCounts: true,
        canUploadExcel: true,
        canReviewComparison: true,
        canDeleteComparisonRows: true,
        canExportReports: true,
        canManageSessions: true,
        canCancelSessions: true,
        canManageTeam: true,
        canManageCatalog: true,
      };
    case 'supervisor':
      return {
        viewQuickCount: true,
        viewComparison: true,
        viewOwnerDashboard: false,
        viewSystemQty: true,
        canCountItems: true,
        canEditDeleteCounts: true,
        canUploadExcel: false,
        canReviewComparison: true,
        canDeleteComparisonRows: true,
        canExportReports: true,
        canManageSessions: false,
        canCancelSessions: false,
        canManageTeam: false,
        canManageCatalog: false,
      };
    case 'viewer':
      return {
        viewQuickCount: true,
        viewComparison: true,
        viewOwnerDashboard: false,
        viewSystemQty: true,
        canCountItems: false,
        canEditDeleteCounts: false,
        canUploadExcel: false,
        canReviewComparison: false,
        canDeleteComparisonRows: false,
        canExportReports: true,
        canManageSessions: false,
        canCancelSessions: false,
        canManageTeam: false,
        canManageCatalog: false,
      };
    case 'counter':
    default:
      return {
        viewQuickCount: true,
        viewComparison: false,
        viewOwnerDashboard: false,
        viewSystemQty: false,
        canCountItems: true,
        canEditDeleteCounts: true,
        canUploadExcel: false,
        canReviewComparison: false,
        canDeleteComparisonRows: false,
        canExportReports: false,
        canManageSessions: false,
        canCancelSessions: false,
        canManageTeam: false,
        canManageCatalog: false,
      };
  }
}

export function sanitizePermissionsMap(raw: unknown): Partial<UserPermissions> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const out: Partial<UserPermissions> = {};
  let hasAny = false;
  for (const key of PERMISSION_KEYS) {
    if (typeof src[key] === 'boolean') {
      out[key] = src[key] as boolean;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function resolveUserPermissions(user: AppUser | null | undefined): UserPermissions {
  if (!user) return getDefaultPermissionsForRole('counter');
  if (user.isBootstrappedOwner) {
    return getDefaultPermissionsForRole('owner');
  }
  const defaults = getDefaultPermissionsForRole(user.role);
  const merged: UserPermissions = {
    ...defaults,
    ...(user.permissions || {}),
  };
  if (user.permissions?.canUploadExcel === undefined && user.canUploadExcel !== undefined) {
    merged.canUploadExcel = Boolean(user.canUploadExcel);
  }
  return merged;
}

export function countEnabledPermissions(perms: Partial<UserPermissions> | UserPermissions): number {
  let count = 0;
  for (const key of PERMISSION_KEYS) {
    if (perms[key]) count += 1;
  }
  return count;
}
