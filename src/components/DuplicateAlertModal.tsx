import { FormEvent, useState } from 'react';
import { AlertTriangle, MapPin, Minus, Plus, User, X } from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import { CountedItem } from '../types/stocktaking';

interface DuplicateAlertModalProps {
  existingItem: CountedItem | null;
  strings: StocktakingStrings['duplicateModal'];
  initialAddQty: number;
  onConfirmAdd: (addQty: number) => void;
  onCancel: () => void;
}

export function DuplicateAlertModal({
  existingItem,
  strings,
  initialAddQty,
  onConfirmAdd,
  onCancel,
}: DuplicateAlertModalProps) {
  const [addQty, setAddQty] = useState<number>(Math.max(1, initialAddQty));

  if (!existingItem) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onConfirmAdd(Math.max(1, Math.round(addQty || 1)));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={strings.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-amber-950 dark:text-amber-200">
                {strings.title}
              </h2>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                {strings.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={strings.cancelBtn}
            className="p-1.5 rounded-lg text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 p-3.5 space-y-1.5">
            <p className="text-sm font-extrabold text-neutral-900 dark:text-white">
              {existingItem.name || existingItem.barcode}
            </p>
            <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
              {existingItem.barcode}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
              <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-300 font-semibold">
                <User className="w-3.5 h-3.5 text-[#F75D08]" />
                {strings.countedBy}: {existingItem.countedByName}
              </span>
              {existingItem.shelf && (
                <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 font-bold">
                  <MapPin className="w-3.5 h-3.5 text-[#F75D08]" />
                  {strings.shelfLabel}: {existingItem.shelf}
                </span>
              )}
            </div>
            <p className="text-xs font-bold text-neutral-700 dark:text-neutral-200 pt-1">
              {strings.currentQty}:{' '}
              <span className="font-mono text-sm text-[#F75D08] tabular-nums">
                {existingItem.quantity}
              </span>
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
              {strings.addQtyLabel}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddQty((q) => Math.max(1, q - 1))}
                className="w-12 h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 flex items-center justify-center hover:border-[#F75D08] cursor-pointer"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                type="number"
                min={1}
                step={1}
                value={addQty}
                onChange={(e) => setAddQty(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
                className="flex-1 h-12 text-center font-mono text-xl font-extrabold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 focus:outline-none focus:border-[#F75D08]"
              />
              <button
                type="button"
                onClick={() => setAddQty((q) => q + 1)}
                className="w-12 h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 flex items-center justify-center hover:border-[#F75D08] cursor-pointer"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm cursor-pointer"
            >
              {strings.addAndSaveBtn}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[46px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-semibold cursor-pointer"
            >
              {strings.cancelBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
