import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, Auth } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Intercept and suppress benign BloomFilter errors from the Firebase Firestore SDK
const originalConsoleError = console.error;
console.error = (...args: any[]) => {
  const msg = args.map(arg => typeof arg === 'string' ? arg : (arg?.message || arg?.toString?.() || '')).join(' ');
  if (msg.includes('BloomFilter error') || msg.includes('BloomFilterError') || msg.includes('Invalid hash count')) {
    return;
  }
  originalConsoleError(...args);
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const realAuth = getAuth(app);

let demoUser: any = null;
const authListeners = new Set<any>();

export const setDemoUser = (user: any) => {
  demoUser = user;
  authListeners.forEach(listener => {
    try {
      listener(user);
    } catch (err) {
      console.error("Error calling auth listener:", err);
    }
  });
};

// Export a Proxy of realAuth for the App's own code so it seamlessly sees the demo user
export const auth = new Proxy(realAuth, {
  get(target, prop, receiver) {
    if (prop === 'currentUser') {
      return demoUser || target.currentUser;
    }
    if (prop === 'onAuthStateChanged') {
      return (nextOrObserver: any, error?: any, completed?: any) => {
        const callback = typeof nextOrObserver === 'function' ? nextOrObserver : nextOrObserver?.next;
        if (callback) {
          authListeners.add(callback);
          const currentUserValue = demoUser || target.currentUser;
          setTimeout(() => {
            try {
              callback(currentUserValue);
            } catch (e) {
              console.error("Error calling auth listener:", e);
            }
          }, 0);
        }
        
        // Also register with the real firebase auth in case it changes
        const unsubscribe = target.onAuthStateChanged((user) => {
          if (!demoUser) {
            try {
              callback?.(user);
            } catch (e) {
              console.error("Error calling auth listener on real state change:", e);
            }
          }
        }, error, completed);

        return () => {
          if (callback) {
            authListeners.delete(callback);
          }
          unsubscribe();
        };
      };
    }
    if (prop === 'onIdTokenChanged') {
      return (nextOrObserver: any, error?: any, completed?: any) => {
        const callback = typeof nextOrObserver === 'function' ? nextOrObserver : nextOrObserver?.next;
        if (callback) {
          authListeners.add(callback);
          const currentUserValue = demoUser || target.currentUser;
          setTimeout(() => {
            try {
              callback(currentUserValue);
            } catch (e) {
              console.error("Error calling token listener:", e);
            }
          }, 0);
        }

        // Also register with the real firebase auth in case it changes
        const unsubscribe = target.onIdTokenChanged((user) => {
          if (!demoUser) {
            try {
              callback?.(user);
            } catch (e) {
              console.error("Error calling token listener on real state change:", e);
            }
          }
        }, error, completed);

        return () => {
          if (callback) {
            authListeners.delete(callback);
          }
          unsubscribe();
        };
      };
    }
    
    // Default: forward to the real Auth object
    const value = Reflect.get(target, prop, receiver);
    if (typeof value === 'function') {
      return value.bind(target);
    }
    return value;
  }
}) as any as Auth;

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

export const signInWithGoogle = async () => {
  const provider = new GoogleAuthProvider();
  try {
    const result = await signInWithPopup(realAuth, provider);
    const user = result.user;
    
    // Check if user exists, if not create them
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: 'editor',
        createdAt: new Date().toISOString()
      });
    }
  } catch (error) {
    console.error("Error signing in with Google", error);
    throw error;
  }
};

export const logOut = async () => {
  try {
    await signOut(realAuth);
  } catch (error) {
    console.error("Error signing out", error);
    throw error;
  }
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  
  if (errorMessage.includes('Missing or insufficient permissions') || errorMessage.includes('permission-denied')) {
    const errInfo: FirestoreErrorInfo = {
      error: errorMessage,
      authInfo: {
        userId: auth.currentUser?.uid,
        email: auth.currentUser?.email,
        emailVerified: auth.currentUser?.emailVerified,
        isAnonymous: auth.currentUser?.isAnonymous,
        tenantId: auth.currentUser?.tenantId,
        providerInfo: auth.currentUser?.providerData.map(provider => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL
        })) || []
      },
      operationType,
      path
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }
  
  // For other errors like quota exceeded, just log and throw a normal error
  console.error(`Firestore ${operationType} error on ${path}:`, errorMessage);
  throw error;
}
