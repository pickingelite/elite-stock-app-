import { ShieldCheck } from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import { UserPermissions } from '../types/stocktaking';
import {
  ACTION_PERMISSION_KEYS,
  PermissionKey,
  VIEW_PERMISSION_KEYS,
} from '../utils/permissions';

interface PermissionsMatrixProps {
  strings: StocktakingStrings;
  value: UserPermissions;
  onChange: (next: UserPermissions) => void;
  compact?: boolean;
}

export function PermissionsMatrix({
  strings,
  value,
  onChange,
  compact = false,
}: PermissionsMatrixProps) {
  const ow = strings.owner;

  const toggleKey = (key: PermissionKey) => {
    onChange({
      ...value,
      [key]: !value[key],
    });
  };

  return (
    <div
      className={`rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-extrabold text-neutral-800 dark:text-neutral-200">
        <ShieldCheck className="w-4 h-4 text-[#F75D08] shrink-0" aria-hidden="true" />
        <span>{ow.permissionsMatrixTitle}</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* View / Visibility checkboxes */}
        <div className="rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2.5 space-y-2">
          <p className="text-[11px] font-extrabold text-[#F75D08]">
            {ow.permissionsViewGroupTitle}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {VIEW_PERMISSION_KEYS.map((key) => (
              <label
                key={key}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  value[key]
                    ? 'border-[#F75D08]/60 bg-[#F75D08]/10 text-neutral-900 dark:text-white'
                    : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(value[key])}
                  onChange={() => toggleKey(key)}
                  className="w-4 h-4 accent-[#F75D08] shrink-0 cursor-pointer"
                />
                <span className="leading-tight">{ow.permissionsLabels[key]}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Operational Actions checkboxes */}
        <div className="rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2.5 space-y-2">
          <p className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
            {ow.permissionsActionGroupTitle}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {ACTION_PERMISSION_KEYS.map((key) => (
              <label
                key={key}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  value[key]
                    ? 'border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 text-neutral-900 dark:text-white'
                    : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(value[key])}
                  onChange={() => toggleKey(key)}
                  className="w-4 h-4 accent-emerald-600 shrink-0 cursor-pointer"
                />
                <span className="leading-tight">{ow.permissionsLabels[key]}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
