import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { auth, realAuth, signInWithGoogle, logOut, setDemoUser } from './firebase';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let timeoutId: NodeJS.Timeout;

    const fallbackUser = {
      uid: 'demo-user-123',
      email: 'demo@treehutshea.com',
      displayName: 'مستخدم تجريبي',
      emailVerified: true,
      isAnonymous: false,
      metadata: {
        creationTime: new Date().toISOString(),
        lastSignInTime: new Date().toISOString()
      },
      providerData: [],
      refreshToken: 'demo-token',
      accessToken: 'demo-token',
      tenantId: null,
      stsTokenManager: {
        accessToken: 'demo-token',
        refreshToken: 'demo-token',
        expirationTime: Date.now() + 3600000
      },
      delete: async () => {},
      getIdToken: async () => 'demo-token',
      getIdTokenResult: async () => ({ token: 'demo-token', authTime: '', expirationTime: '', signInProvider: '', claims: {} }),
      reload: async () => {},
      toJSON: () => ({
        uid: 'demo-user-123',
        email: 'demo@treehutshea.com',
        displayName: 'مستخدم تجريبي',
        emailVerified: true,
        isAnonymous: false
      })
    } as unknown as User;

    // Safety timeout of 1.5 seconds. If Firebase Auth state observer doesn't fire
    // within 1.5 seconds, we fallback to a demo session.
    timeoutId = setTimeout(() => {
      console.warn("Firebase Auth timed out or was blocked. Falling back to demo user.");
      if (localStorage.getItem('explicit_sign_out') === 'true') {
        setUser(null);
        setLoading(false);
      } else {
        setDemoUser(fallbackUser);
        setUser(fallbackUser);
        setLoading(false);
      }
    }, 1500);

    const unsubscribe = onAuthStateChanged(realAuth, (firebaseUser) => {
      clearTimeout(timeoutId);
      if (firebaseUser) {
        localStorage.removeItem('explicit_sign_out');
        setDemoUser(firebaseUser);
        setUser(firebaseUser);
      } else {
        // In iframe/preview environments, if no user is authenticated,
        // we automatically fallback to the demo user unless they explicitly logged out.
        if (localStorage.getItem('explicit_sign_out') === 'true') {
          setDemoUser(null);
          setUser(null);
        } else {
          setDemoUser(fallbackUser);
          setUser(fallbackUser);
        }
      }
      setLoading(false);
    }, (error) => {
      console.error("Firebase Auth observer error:", error);
      clearTimeout(timeoutId);
      if (localStorage.getItem('explicit_sign_out') === 'true') {
        setDemoUser(null);
        setUser(null);
      } else {
        setDemoUser(fallbackUser);
        setUser(fallbackUser);
      }
      setLoading(false);
    });

    return () => {
      clearTimeout(timeoutId);
      unsubscribe();
    };
  }, []);

  const signIn = async () => {
    localStorage.removeItem('explicit_sign_out');
    await signInWithGoogle();
  };

  const signOut = async () => {
    localStorage.setItem('explicit_sign_out', 'true');
    setUser(null);
    setDemoUser(null);
    await logOut();
  };

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
