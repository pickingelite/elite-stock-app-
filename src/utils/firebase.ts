import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  setLogLevel as setFirestoreLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAPPED_OWNER_EMAIL = 'pickingelite@gmail.com';
export const BOOTSTRAPPED_OWNER_EMAILS = [
  'pickingelite@gmail.com',
  'razanmart2026@gmail.com',
] as const;

export function isBootstrappedOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return BOOTSTRAPPED_OWNER_EMAILS.some((e) => e.toLowerCase() === clean);
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
// Suppress unhandled SDK console.error spam during PersistentStream RESOURCE_EXHAUSTED backoff loops;
// quota exhaustion is detected cleanly by our write watchdog and surfaced via the UI banner.
setFirestoreLogLevel('silent');
export const auth = getAuth(app);

let firestoreNetworkPaused = false;

export async function pauseFirestoreNetwork(): Promise<void> {
  if (firestoreNetworkPaused) return;
  firestoreNetworkPaused = true;
  try {
    await disableNetwork(db);
  } catch {
    // Ignore if already disabled or offline
  }
}

export async function resumeFirestoreNetwork(): Promise<void> {
  if (!firestoreNetworkPaused) return;
  firestoreNetworkPaused = false;
  try {
    await enableNetwork(db);
  } catch {
    // Ignore if network cannot be re-enabled immediately
  }
}

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('firestore-write-timeout-quota')
  );
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch {
    // Non-fatal offline or permission check
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmailPassword(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function sendResetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

/**
 * Provisions a new Firebase Auth email/password user via a secondary app instance
 * so the currently signed-in Owner session is never interrupted.
 */
export async function provisionEmailPasswordAccount(
  email: string,
  password: string,
  displayName?: string
): Promise<string> {
  const secondaryName = 'elite_provision_secondary';
  const secondaryApp = getApps().some((a) => a.name === secondaryName)
    ? getApp(secondaryName)
    : initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  const cleanEmail = email.trim();
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    if (displayName?.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Non-fatal if verification email dispatch fails or is throttled
    }
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return uid;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('email-already-in-use')) {
      const existingCred = await signInWithEmailAndPassword(
        secondaryAuth,
        cleanEmail,
        password
      );
      const uid = existingCred.user.uid;
      await signOut(secondaryAuth);
      return uid;
    }
    throw err;
  }
}

export async function ensureAnonymousFirebaseAuth(): Promise<string> {
  if (auth.currentUser?.uid) {
    return auth.currentUser.uid;
  }
  const cred = await signInAnonymously(auth);
  return cred.user.uid;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}
