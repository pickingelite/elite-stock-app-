import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldAlert } from 'lucide-react';
import { Locale } from '../types/stocktaking';
import {
  DEFAULT_OWNER_SECURITY_PIN,
  SecurityPasswordRecord,
  verifyOwnerSecurityCode,
} from '../utils/securityCrypto';
import { DashboardModal } from './DashboardModal';

interface OwnerPinModalProps {
  isOpen: boolean;
  locale: Locale;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  securityConfig: SecurityPasswordRecord | null;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}

export function OwnerPinModal({
  isOpen,
  locale,
  title,
  description,
  confirmLabel,
  danger = true,
  securityConfig,
  onConfirm,
  onClose,
}: OwnerPinModalProps) {
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPinInput('');
      setShowPin(false);
      setError('');
      setBusy(false);
    }
  }, [isOpen]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = pinInput.trim();
    if (!clean) {
      setError(
        locale === 'ar'
          ? 'يرجى إدخال الكود السري للمالك للمتابعة.'
          : 'Please enter the Owner secret code to continue.'
      );
      return;
    }

    setBusy(true);
    setError('');
    try {
      const ok = await verifyOwnerSecurityCode(clean, securityConfig);
      if (!ok) {
        setError(
          locale === 'ar'
            ? 'الكود السري للمالك غير صحيح. تم منع العملية.'
            : 'Invalid Owner secret code. Action blocked.'
        );
        setBusy(false);
        return;
      }
      await onConfirm();
      onClose();
    } catch {
      setError(
        locale === 'ar'
          ? 'تعذر التحقق من الكود السري.'
          : 'Could not verify the Owner secret code.'
      );
    } finally {
      setBusy(false);
    }
  };

  const hasCustomPin = Boolean(
    securityConfig?.cancelPasswordHash && securityConfig?.cancelPasswordSalt
  );

  return (
    <DashboardModal
      isOpen={isOpen}
      title={title}
      subtitle={
        locale === 'ar'
          ? 'إجراء محمي بكود المالك السري'
          : 'Protected by Owner Secret Code'
      }
      maxWidthClass="max-w-md"
      closeDisabled={busy}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className={`rounded-xl border px-3.5 py-3 flex items-start gap-2.5 text-xs ${
            danger
              ? 'border-red-300 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              : 'border-amber-300 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
          }`}
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-bold">{description}</p>
            <p className="text-[11px] opacity-85">
              {locale === 'ar'
                ? 'لا يمكن إتمام هذا الإجراء لأي مستخدم أو مشرف بدون إدخال كود المالك السري المعتمد.'
                : 'No user or supervisor can execute this action without entering the authorized Owner secret code.'}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-extrabold text-neutral-700 dark:text-neutral-300">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
              {locale === 'ar' ? 'الكود السري للمالك (Owner PIN)' : 'Owner Secret Code (PIN)'}
            </span>
          </label>
          <div className="relative">
            <input
              type={showPin ? 'text' : 'password'}
              value={pinInput}
              autoFocus
              disabled={busy}
              autoComplete="off"
              onChange={(e) => {
                setPinInput(e.target.value);
                if (error) setError('');
              }}
              placeholder={
                locale === 'ar' ? 'أدخل كود المالك السري...' : 'Enter Owner secret code...'
              }
              className="w-full min-h-[42px] px-3.5 pe-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm font-bold tracking-wider focus:outline-none focus:border-[#F75D08]"
            />
            <button
              type="button"
              onClick={() => setShowPin((prev) => !prev)}
              aria-label={showPin ? 'Hide' : 'Show'}
              className="absolute inset-y-0 end-2 px-1.5 inline-flex items-center text-neutral-500 hover:text-neutral-800 dark:hover:text-white cursor-pointer"
            >
              {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {!hasCustomPin && (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {locale === 'ar'
                ? `الكود الافتراضي للمالك حالياً هو (${DEFAULT_OWNER_SECURITY_PIN}) ويمكن تغييره من إعدادات الأمان في لوحة المالك.`
                : `Default Owner code is (${DEFAULT_OWNER_SECURITY_PIN}) until changed in Owner Dashboard security settings.`}
            </p>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold hover:border-[#F75D08] cursor-pointer disabled:opacity-50"
          >
            {locale === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={busy || !pinInput.trim()}
            className={`min-h-[40px] px-4 rounded-xl text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#F75D08] hover:bg-[#e15307]'
            }`}
          >
            {busy
              ? locale === 'ar'
                ? 'جاري التحقق...'
                : 'Verifying...'
              : confirmLabel ||
                (locale === 'ar' ? 'تأكيد وتنفيذ' : 'Confirm & Execute')}
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}
