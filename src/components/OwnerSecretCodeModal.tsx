import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  SecurityPasswordRecord,
  verifyOwnerSecretCode,
} from '../utils/securityCrypto';

interface OwnerSecretCodeModalProps {
  isOpen: boolean;
  strings: StocktakingStrings;
  securityConfig: SecurityPasswordRecord | null | undefined;
  ownerPins?: string[];
  actionDescription?: string;
  onVerified: () => Promise<void> | void;
  onClose: () => void;
}

export function OwnerSecretCodeModal({
  isOpen,
  strings,
  securityConfig,
  ownerPins = [],
  actionDescription,
  onVerified,
  onClose,
}: OwnerSecretCodeModalProps) {
  const ow = strings.owner;
  const [codeInput, setCodeInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setCodeInput('');
      setShowCode(false);
      setErrorMsg('');
      setIsBusy(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const clean = codeInput.trim();
    if (!clean) {
      setErrorMsg(ow.secretCodeWrongError);
      return;
    }
    setIsBusy(true);
    setErrorMsg('');
    try {
      const ok = await verifyOwnerSecretCode(clean, securityConfig, ownerPins);
      if (!ok) {
        setErrorMsg(ow.secretCodeWrongError);
        return;
      }
      await onVerified();
      onClose();
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-secret-code-modal-title"
      onClick={() => {
        if (!isBusy) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-2xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-neutral-900 p-5 space-y-4 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-[#F75D08] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3
              id="owner-secret-code-modal-title"
              className="text-base font-extrabold text-neutral-900 dark:text-white"
            >
              {ow.secretCodeModalTitle}
            </h3>
            {actionDescription && (
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                {actionDescription}
              </p>
            )}
          </div>
        </div>

        <p className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] font-bold text-amber-900 dark:text-amber-200">
          {!securityConfig?.cancelPasswordHash ? ow.secretCodeDefaultHint : ow.ownerPinHintNote}
        </p>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
            {ow.secretCodeModalInputLabel}
          </label>
          <div className="relative">
            <input
              type={showCode ? 'text' : 'password'}
              dir="ltr"
              autoFocus
              value={codeInput}
              onChange={(e) => {
                setCodeInput(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={ow.secretCodeModalPlaceholder}
              className="w-full min-h-[44px] ps-3 pe-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
            />
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              aria-label={
                showCode
                  ? strings.login.hidePasswordAria
                  : strings.login.showPasswordAria
              }
              className="absolute inset-y-0 end-1 my-auto w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {errorMsg && (
            <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
          >
            {ow.cancelAction}
          </button>
          <button
            type="submit"
            disabled={isBusy || !codeInput.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white text-xs sm:text-sm font-extrabold disabled:opacity-50 cursor-pointer"
          >
            {ow.secretCodeConfirmBtn}
          </button>
        </div>
      </form>
    </div>
  );
}
