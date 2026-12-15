import { FormEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Store,
  Sun,
  User,
} from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import { AppUser, Locale, StocktakeSession, ThemeMode } from '../types/stocktaking';
import {
  auth,
  ensureAnonymousFirebaseAuth,
  isBootstrappedOwnerEmail,
  sendResetPassword,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutFirebase,
} from '../utils/firebase';
import { resolveAndSyncEmailUser } from '../utils/cloudSync';
import {
  extractOwnerPins,
  hasLocalEmailAuthRecord,
  loadLocalSecurityConfig,
  saveLocalEmailAuthRecord,
  verifyLocalEmailAuthRecord,
  verifyOwnerSecretCode,
} from '../utils/securityCrypto';
import {
  findMatchingTeamAccount,
  isSessionCompletedForUser,
  isUserAssignedToSession,
} from '../utils/sessionAccess';
import { loadBatchCompletedAt, loadCachedOwnerInvites } from '../utils/storage';
import { resolveUserPermissions } from '../utils/permissions';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  locale: Locale;
  theme: ThemeMode;
  strings: StocktakingStrings;
  teamAccounts: AppUser[];
  sessions: StocktakeSession[];
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onLoginSuccess: (user: AppUser, preferredSessionId?: string) => void;
}

function isNetworkOrQuotaAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    !navigator.onLine ||
    msg.includes('network-request-failed') ||
    msg.includes('quota') ||
    msg.includes('resource-exhausted') ||
    msg.includes('too-many-requests') ||
    msg.includes('unavailable') ||
    msg.includes('timeout') ||
    msg.includes('internal-error') ||
    msg.includes('offline')
  );
}

export function LoginScreen({
  locale,
  theme,
  strings,
  teamAccounts,
  sessions,
  onToggleLocale,
  onToggleTheme,
  onLoginSuccess,
}: LoginScreenProps) {
  const ln = strings.login;
  const [mode, setMode] = useState<'team' | 'owner'>('team');

  // Team PIN login state
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Owner email/password login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Reset password state
  const [showResetBox, setShowResetBox] = useState(false);
  const [resetEmail, setResetEmail] = useState('');

  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const liveAccountMatch = useMemo(
    () => findMatchingTeamAccount(teamAccounts, username, pin),
    [teamAccounts, username, pin]
  );

  const previewAssignedSessions = useMemo(() => {
    if (liveAccountMatch.reason !== 'ok' || !liveAccountMatch.matched) return [];
    const matched = liveAccountMatch.matched;
    const perms = resolveUserPermissions(matched);
    if (matched.role === 'owner' || perms.viewOwnerDashboard || perms.viewComparison) {
      const assigned = sessions.filter(
        (s) => s.status === 'active' && isUserAssignedToSession(matched, s)
      );
      return assigned.length > 0 ? assigned : sessions.filter((s) => s.status === 'active');
    }
    const direct = sessions.filter(
      (s) =>
        s.status === 'active' &&
        isUserAssignedToSession(matched, s) &&
        !isSessionCompletedForUser(matched, s, loadBatchCompletedAt(s.id, matched.id))
    );
    return direct.length > 0 ? direct : sessions.filter((s) => s.status === 'active');
  }, [liveAccountMatch, sessions]);

  const handleTeamLogin = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!pin.trim()) return;

    const lookup = findMatchingTeamAccount(teamAccounts, username, pin);
    if (lookup.reason === 'inactive') {
      setErrorMsg(ln.inactiveAccountError);
      return;
    }
    if (lookup.reason !== 'ok' || !lookup.matched) {
      setErrorMsg(ln.invalidPinError);
      return;
    }

    const matched = lookup.matched;
    const perms = resolveUserPermissions(matched);
    const assignedDirect = sessions.filter(
      (s) =>
        s.status === 'active' &&
        isUserAssignedToSession(matched, s) &&
        !isSessionCompletedForUser(matched, s, loadBatchCompletedAt(s.id, matched.id))
    );
    const activeSessions = sessions.filter((s) => s.status === 'active');
    const assigned =
      matched.role === 'owner' ||
      ((perms.viewOwnerDashboard || perms.viewComparison) &&
        !matched.sessionId?.trim() &&
        assignedDirect.length === 0) ||
      assignedDirect.length === 0
        ? activeSessions
        : assignedDirect;
    const preferredSessionId = assigned[0]?.id || activeSessions[0]?.id || sessions[0]?.id;

    // Immediate local login without waiting for Firestore or Firebase Auth network latency
    const existingUid = auth.currentUser?.uid;
    onLoginSuccess(
      existingUid ? { ...matched, authUid: existingUid } : matched,
      preferredSessionId
    );
    if (navigator.onLine && !existingUid) {
      void ensureAnonymousFirebaseAuth().catch(() => {});
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setIsBusy(true);
    try {
      const cred = await signInWithGoogle();
      const userEmail = cred.user.email || '';
      const fallbackName = cred.user.displayName || userEmail.split('@')[0];

      if (isBootstrappedOwnerEmail(userEmail)) {
        onLoginSuccess({
          id: cred.user.uid,
          authUid: cred.user.uid,
          name: fallbackName,
          email: userEmail,
          role: 'owner',
          pin: '',
          isActive: true,
          createdAt: Date.now(),
          isBootstrappedOwner: true,
          isCloudAccount: true,
        });
        void resolveAndSyncEmailUser({
          uid: cred.user.uid,
          email: userEmail,
          displayName: fallbackName,
          emailVerified: cred.user.emailVerified,
        }).catch(() => {});
        return;
      }

      const resolved = await resolveAndSyncEmailUser({
        uid: cred.user.uid,
        email: userEmail,
        displayName: fallbackName,
        emailVerified: cred.user.emailVerified,
      });

      if (!resolved.authorized) {
        await signOutFirebase().catch(() => {});
        setErrorMsg(ln.notAuthorizedEmailError);
        return;
      }

      onLoginSuccess({
        id: cred.user.uid,
        authUid: cred.user.uid,
        name: resolved.displayName,
        email: userEmail,
        role: resolved.role,
        permissions: resolved.permissions,
        pin: '',
        isActive: true,
        createdAt: Date.now(),
        isBootstrappedOwner: resolved.isBootstrappedOwner,
        isCloudAccount: true,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code.includes('popup-closed')) {
        setErrorMsg(ln.popupClosedError);
      } else {
        setErrorMsg(ln.notAuthorizedEmailError);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const tryLocalEmailFallback = async (cleanEmail: string, rawPassword: string): Promise<boolean> => {
    const isBootstrapped = isBootstrappedOwnerEmail(cleanEmail);
    const hasLocalVerifier = hasLocalEmailAuthRecord(cleanEmail);

    if (hasLocalVerifier) {
      const valid = await verifyLocalEmailAuthRecord(cleanEmail, rawPassword);
      if (!valid) return false;
    } else if (isBootstrapped) {
      const secCfg = loadLocalSecurityConfig();
      const validSecret = await verifyOwnerSecretCode(
        rawPassword,
        secCfg,
        extractOwnerPins(teamAccounts)
      );
      if (!validSecret) return false;
    } else {
      return false;
    }

    if (isBootstrapped) {
      onLoginSuccess({
        id: `local_owner_${cleanEmail}`,
        name: cleanEmail.split('@')[0],
        email: cleanEmail,
        role: 'owner',
        pin: '',
        isActive: true,
        createdAt: Date.now(),
        isBootstrappedOwner: true,
        isCloudAccount: true,
      });
      return true;
    }

    const cachedInv = loadCachedOwnerInvites().find(
      (inv) => inv.email.trim().toLowerCase() === cleanEmail && inv.isActive
    );
    if (!cachedInv) return false;

    onLoginSuccess({
      id: cachedInv.provisionedUid || `local_invite_${cachedInv.inviteId}`,
      name: cachedInv.displayName || cleanEmail.split('@')[0],
      email: cleanEmail,
      role: cachedInv.role || 'counter',
      permissions: cachedInv.permissions,
      pin: '',
      isActive: true,
      createdAt: Date.now(),
      isBootstrappedOwner: false,
      isCloudAccount: true,
    });
    return true;
  };

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) return;

    // Fast path when browser is explicitly offline
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsBusy(true);
      try {
        const ok = await tryLocalEmailFallback(cleanEmail, password);
        if (!ok) {
          setErrorMsg(ln.invalidEmailCredsError);
        }
      } finally {
        setIsBusy(false);
      }
      return;
    }

    setIsBusy(true);
    try {
      const cred = await Promise.race([
        signInWithEmailPassword(cleanEmail, password),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('auth-timeout')), 6000)
        ),
      ]);
      const userEmail = (cred.user.email || cleanEmail).trim().toLowerCase();
      const fallbackName = cred.user.displayName || userEmail.split('@')[0];

      // Cache salted verifier locally for future offline/quota-exceeded logins
      void saveLocalEmailAuthRecord(userEmail, password);

      if (isBootstrappedOwnerEmail(userEmail)) {
        onLoginSuccess({
          id: cred.user.uid,
          authUid: cred.user.uid,
          name: fallbackName,
          email: userEmail,
          role: 'owner',
          pin: '',
          isActive: true,
          createdAt: Date.now(),
          isBootstrappedOwner: true,
          isCloudAccount: true,
        });
        void resolveAndSyncEmailUser({
          uid: cred.user.uid,
          email: userEmail,
          displayName: fallbackName,
          emailVerified: cred.user.emailVerified,
        }).catch(() => {});
        return;
      }

      const resolved = await resolveAndSyncEmailUser({
        uid: cred.user.uid,
        email: userEmail,
        displayName: fallbackName,
        emailVerified: cred.user.emailVerified,
      });

      if (!resolved.authorized) {
        await signOutFirebase().catch(() => {});
        setErrorMsg(ln.notAuthorizedEmailError);
        return;
      }

      onLoginSuccess({
        id: cred.user.uid,
        authUid: cred.user.uid,
        name: resolved.displayName,
        email: userEmail,
        role: resolved.role,
        permissions: resolved.permissions,
        pin: '',
        isActive: true,
        createdAt: Date.now(),
        isBootstrappedOwner: resolved.isBootstrappedOwner,
        isCloudAccount: true,
      });
    } catch (err) {
      if (isNetworkOrQuotaAuthError(err)) {
        const fallbackOk = await tryLocalEmailFallback(cleanEmail, password);
        if (fallbackOk) return;
      }
      setErrorMsg(ln.invalidEmailCredsError);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendReset = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const targetEmail = (resetEmail || email).trim();
    if (!targetEmail) return;
    setIsBusy(true);
    try {
      await sendResetPassword(targetEmail);
      setInfoMsg(ln.resetSentMsg(targetEmail));
      setShowResetBox(false);
    } catch {
      setErrorMsg(ln.resetErrorMsg);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-100 dark:bg-neutral-950 text-neutral-900 dark:text-white flex flex-col">
      {/* Top Bar */}
      <div className="max-w-5xl w-full mx-auto px-4 pt-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BrandLogo alt={strings.appName} size="sm" />
          <span className="font-extrabold text-base text-neutral-900 dark:text-white">
            {strings.appName}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleLocale}
            aria-label={strings.langToggleAria}
            className="min-h-[42px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 cursor-pointer"
          >
            <Globe className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
            <span>{strings.langToggle}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? strings.themeToLight : strings.themeToDark}
            className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Center Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg p-5 sm:p-7 space-y-5">
          <div className="text-center space-y-1">
            <h1 className="text-xl sm:text-2xl font-extrabold text-neutral-900 dark:text-white">
              {ln.title}
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
              {ln.subtitle}
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => {
                setMode('team');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] px-3 text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer ${
                mode === 'team'
                  ? 'bg-[#F75D08] text-white shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {ln.teamTab}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('owner');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] px-3 text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer ${
                mode === 'owner'
                  ? 'bg-[#F75D08] text-white shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {ln.ownerTab}
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2 text-xs sm:text-sm text-rose-800 dark:text-rose-200 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start gap-2 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{infoMsg}</span>
            </div>
          )}

          {mode === 'team' ? (
            <form onSubmit={handleTeamLogin} className="space-y-4">
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {ln.pinModeLabel}
              </p>

              <div>
                <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
                  {ln.usernameLabel}
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3.5"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={ln.usernamePlaceholder}
                    className="w-full min-h-[46px] ps-10 pe-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
                  {ln.pinLabel}
                </label>
                <div className="relative">
                  <KeyRound
                    className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3.5"
                    aria-hidden="true"
                  />
                  <input
                    type={showPin ? 'text' : 'password'}
                    dir="ltr"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder={ln.pinPlaceholder}
                    required
                    className="w-full min-h-[46px] ps-10 pe-11 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm font-mono focus:outline-none focus:border-[#F75D08]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((s) => !s)}
                    aria-label={showPin ? ln.hidePasswordAria : ln.showPasswordAria}
                    className="absolute inset-y-0 end-1 my-auto w-9 h-9 inline-flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {previewAssignedSessions.length > 0 && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/40 px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                    <Store className="w-4 h-4 text-[#F75D08] shrink-0" aria-hidden="true" />
                    <span>
                      {previewAssignedSessions.length === 1
                        ? ln.assignedSessionBadgeLabel
                        : ln.assignedSessionsBadgeLabel}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {previewAssignedSessions.map((sess) => (
                      <span
                        key={sess.id}
                        className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold text-neutral-900 dark:text-white"
                      >
                        {sess.clientName}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isBusy || !pin.trim()}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white font-extrabold text-sm transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isBusy ? ln.signingIn : ln.teamSignInBtn}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleGoogleLogin}
                className="w-full min-h-[48px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 hover:border-[#F75D08] font-bold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-5 h-5 text-[#F75D08]" aria-hidden="true" />
                <span>{isBusy ? ln.signingIn : ln.googleSignInBtn}</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-neutral-200 dark:border-neutral-800" />
                <span className="shrink mx-3 text-[11px] font-semibold text-neutral-400">
                  {ln.emailDivider}
                </span>
                <div className="flex-grow border-t border-neutral-200 dark:border-neutral-800" />
              </div>

              <form onSubmit={handleEmailLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
                    {ln.emailLabel}
                  </label>
                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3.5"
                      aria-hidden="true"
                    />
                    <input
                      type="email"
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={ln.emailPlaceholder}
                      required
                      className="w-full min-h-[46px] ps-10 pe-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      {ln.passwordLabel}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email);
                        setShowResetBox((v) => !v);
                      }}
                      className="text-xs font-bold text-[#F75D08] hover:underline cursor-pointer"
                    >
                      {ln.forgotPasswordBtn}
                    </button>
                  </div>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3.5"
                      aria-hidden="true"
                    />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={ln.passwordPlaceholder}
                      required
                      className="w-full min-h-[46px] ps-10 pe-11 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? ln.hidePasswordAria : ln.showPasswordAria}
                      className="absolute inset-y-0 end-1 my-auto w-9 h-9 inline-flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isBusy || !email.trim() || !password}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white font-extrabold text-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isBusy ? ln.signingIn : ln.emailSignInBtn}
                </button>
              </form>

              {/* Inline Password Reset Form */}
              {showResetBox && (
                <form
                  onSubmit={handleSendReset}
                  className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-extrabold text-amber-950 dark:text-amber-200">
                    {ln.resetPasswordTitle}
                  </p>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300">
                    {ln.resetPasswordHint}
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      dir="ltr"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder={ln.emailPlaceholder}
                      required
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:border-[#F75D08]"
                    />
                    <button
                      type="submit"
                      disabled={isBusy || !resetEmail.trim()}
                      className="min-h-[40px] px-3 rounded-xl bg-[#F75D08] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {ln.sendResetBtn}
                    </button>
                  </div>
                </form>
              )}

              <p className="text-[11px] text-center text-neutral-400">{ln.ownerHint}</p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
