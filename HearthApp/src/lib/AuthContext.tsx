import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword,createUserWithEmailAndPassword, sendPasswordResetEmail,  signOut as firebaseSignOut, User } from 'firebase/auth';
import { auth } from './firebase';
import { api } from './apiClient';
import { registerForPushNotifications } from './push';
import { setupPushListeners } from './push';

type Household = { id: string; name: string; created_at: string };
type Member = {
  id: string;
  household_id: string;
  display_name: string;
  is_admin: boolean;
  joined_at: string;
  firebase_uid: string;
  left_at: string | null;
};

type AuthContextValue = {
  user: User | null;
  household: Household | null;
  member: Member | null;
  members: Member[];
  allMembers: Member[];
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshHousehold: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [allMembers, setAllMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);

  const members = allMembers.filter((m) => !m.left_at);

  const loadHouseholdData = useCallback(async (firebaseUser: User) => {
    try {
      const households = await api.get<Household[]>('/households/me');
      const currentHousehold = households[0] ?? null;
      setHousehold(currentHousehold);

      if (currentHousehold) {
        const householdMembers = await api.get<Member[]>(`/households/${currentHousehold.id}/members`);
        setAllMembers(householdMembers);
        const currentMember = householdMembers.find((m) => m.firebase_uid === firebaseUser.uid) ?? null;
        setMember(currentMember);
        if (currentMember) {
          registerForPushNotifications(currentMember.id);
        }
      } else {
        setAllMembers([]);
        setMember(null);
      }
    } catch (error) {
      console.error('Failed to load household', error);
      setHousehold(null);
      setMember(null);
      setAllMembers([]);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);

      if (firebaseUser) {
        await loadHouseholdData(firebaseUser);
      } else {
        setHousehold(null);
        setMember(null);
        setAllMembers([]);
      }

      setLoading(false);
    });

    return unsubscribe;
  }, [loadHouseholdData]);

  useEffect(() => {
    const cleanup = setupPushListeners();
    return cleanup;
  }, []);

  async function signIn(email: string, password: string) {
    await signInWithEmailAndPassword(auth, email, password);
  }

  async function signUp(email: string, password: string) {
    await createUserWithEmailAndPassword(auth, email, password);
  }

  async function resetPassword(email: string) {
    await sendPasswordResetEmail(auth, email);
  }
  async function signOut() {
    await firebaseSignOut(auth);
  }

  async function refreshHousehold() {
    if (auth.currentUser) {
      await loadHouseholdData(auth.currentUser);
    }
  }

  return (
    <AuthContext.Provider
      value={{ user, household, member, members, allMembers, loading, signIn, signUp, resetPassword, signOut, refreshHousehold }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}