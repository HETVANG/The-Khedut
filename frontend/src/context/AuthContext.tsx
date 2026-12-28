import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import i18n from '../i18n';
import { registerTokenWithBackend, unregisterTokenFromBackend } from '../services/native';

interface User {
  id: string;
  name: string;
  email: string;
  role: 'farmer' | 'expert' | 'admin';
  phone?: string;
  settings: {
    language: string;
    theme: 'light' | 'dark';
  };
  farmLocation?: {
    latitude: number;
    longitude: number;
    address: string;
    village?: string;
    city?: string;
    district?: string;
    state?: string;
    postcode?: string;
  };
  
  // Subscription properties
  plan: 'free' | 'premium' | 'enterprise';
  subscriptionStatus: 'active' | 'inactive' | 'expired' | 'trialing';
  subscriptionType: 'monthly' | 'yearly' | 'trial' | 'none';
  trialStartDate?: string;
  trialEndDate?: string;
  subscriptionExpiry?: string;
  paymentProvider?: 'stripe' | 'razorpay' | 'upi' | 'none';
  scansUsedToday: number;
  chatMessagesToday: number;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (phoneOrEmail: string, password: string) => Promise<void>;
  requestLoginOtp: (phone: string) => Promise<any>;
  verifyLoginOtp: (phone: string, otp: string) => Promise<any>;
  adminLogin: (email: string, password: string) => Promise<void>;
  register: (payload: any) => Promise<void>;

  farmLocation: any;
  logout: () => void;
  updateSettings: (language: string, theme: 'light' | 'dark', farmLocation?: any) => Promise<void>;
  setFarmLocationLocally: (loc: any) => void;
  updateUser: (userData: any) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  console.log('[The Khedut Startup Log] Loading Authentication');
  const [user, setUser] = useState<User | null>(() => {
    const cachedUser = localStorage.getItem('user');
    try {
      return cachedUser ? JSON.parse(cachedUser) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));
  // High-performance optimistic auth: if token and cached user profile exist in localStorage,
  // do NOT stall the UI behind a spinner; render immediately and validate/refresh in background.
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const cachedToken = localStorage.getItem('token');
    const cachedUser = localStorage.getItem('user');
    return !!(cachedToken && !cachedUser);
  });
  const [farmLocation, setFarmLocation] = useState<any>(null);
  const skipProfileFetchRef = useRef<boolean>(false);

  // Sync farmLocation whenever user profile loads/updates or from guest storage fallback
  useEffect(() => {
    if (user && user.farmLocation) {
      setFarmLocation(user.farmLocation);
    } else {
      const guestLoc = localStorage.getItem('guestFarmLocation');
      if (guestLoc) {
        try {
          setFarmLocation(JSON.parse(guestLoc));
        } catch {
          setFarmLocation(null);
        }
      } else {
        setFarmLocation(null);
      }
    }
  }, [user]);

  const fetchProfile = async (silent: boolean = false) => {
    try {
      if (!silent) {
        setIsLoading(true);
      }
      // Use a fast timeout (8000ms) for startup profile revalidation so slow backends or
      // offline states never stall application responsiveness.
      const res = await api.get('/auth/me', { timeout: 8000 });
      if (res.data && res.data.success) {
        setUser(res.data.user);
        localStorage.setItem('user', JSON.stringify(res.data.user));
        if (res.data.user?.settings?.language) {
          const userLang = res.data.user.settings.language;
          i18n.changeLanguage(userLang);
          localStorage.setItem('km-lang', userLang);
        }
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        console.warn('[Auth Context] Session expired or invalid (401/403). Clearing credentials.');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setToken(null);
        setUser(null);
      } else {
        // Offline resilience: if network fails or backend is cold-starting, preserve cached user
        console.warn('[Auth Context] Background profile revalidation deferred. Preserving cached session for offline resilience.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      if (skipProfileFetchRef.current) {
        skipProfileFetchRef.current = false;
        setIsLoading(false);
        return;
      }
      // If cached user exists, revalidate in background (silent = true) so Dashboard mounts instantly (<100ms)
      const hasCachedUser = !!user;
      fetchProfile(hasCachedUser);
    } else {
      setIsLoading(false);
    }
  }, [token]);

  const applyAuthenticatedSession = (userToken: string, userData: User) => {
    skipProfileFetchRef.current = true;
    localStorage.setItem('token', userToken);
    localStorage.setItem('user', JSON.stringify(userData));
    setToken(userToken);
    setUser(userData);
    setIsLoading(false);
    if (userData?.settings?.language) {
      const userLang = userData.settings.language;
      i18n.changeLanguage(userLang);
      localStorage.setItem('km-lang', userLang);
    }
    registerTokenWithBackend().catch(() => {});
  };

  const login = async (phoneOrEmail: string, password: string) => {
    const trimmed = (phoneOrEmail || '').trim();
    const isEmail = trimmed.includes('@');
    const payload = isEmail
      ? { email: trimmed, password }
      : { phone: trimmed, mobile: trimmed, password };
    const res = await api.post('/auth/login', payload);
    if (res.data && res.data.success) {
      applyAuthenticatedSession(res.data.token, res.data.user);
    }
  };

  const requestLoginOtp = async (phone: string) => {
    const cleanPhone = (phone || '').trim();
    const res = await api.post('/auth/login/request-otp', {
      phone: cleanPhone,
      mobile: cleanPhone,
    });
    return res.data;
  };

  const verifyLoginOtp = async (phone: string, otp: string) => {
    const cleanPhone = (phone || '').trim();
    const res = await api.post('/auth/login/verify-otp', {
      phone: cleanPhone,
      mobile: cleanPhone,
      otp: String(otp || '').trim(),
    });
    if (res.data && res.data.success && res.data.token && res.data.user) {
      applyAuthenticatedSession(res.data.token, res.data.user);
    }
    return res.data;
  };

  const adminLogin = async (email: string, password: string) => {
    const trimmedEmail = (email || '').trim().toLowerCase();
    const res = await api.post('/auth/login', {
      email: trimmedEmail,
      password,
      portal: 'admin',
    });
    if (!res.data?.success || !res.data?.token || !res.data?.user) {
      throw new Error(res.data?.message || 'Administrator authentication failed.');
    }

    const { token: userToken, user: userData } = res.data;
    if (userData.role !== 'admin') {
      throw Object.assign(
        new Error('Access denied: Administrator privileges are required for this portal.'),
        { isRoleRejected: true }
      );
    }

    // Confirm role authorization on the backend before persisting the admin session
    await api.get('/auth/admin/stats', {
      headers: { Authorization: `Bearer ${userToken}` },
    });

    applyAuthenticatedSession(userToken, userData);
  };

  const register = async (payload: any) => {
    const res = await api.post('/auth/register', payload);
    if (res.data && res.data.success) {
      applyAuthenticatedSession(res.data.token, res.data.user);
    }
  };



  const logout = () => {
    unregisterTokenFromBackend().catch(() => {});
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('authToken');
    localStorage.removeItem('accessToken');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    
    setToken(null);
    setUser(null);
    setFarmLocation(null);

    // Redirect to public landing page and trigger clean window state reset
    window.location.href = '/';
  };

  const updateSettings = async (language: string, theme: 'light' | 'dark', farmLocation?: any) => {
    const res = await api.put('/auth/settings', { language, theme, farmLocation });
    if (res.data && res.data.success) {
      setUser(res.data.user);
      localStorage.setItem('user', JSON.stringify(res.data.user));
    }
  };

  const setFarmLocationLocally = (loc: any) => {
    setFarmLocation(loc);
    if (user) {
      const updatedUser = {
        ...user,
        farmLocation: loc
      };
      setUser(updatedUser);
      localStorage.setItem('user', JSON.stringify(updatedUser));
    } else {
      localStorage.setItem('guestFarmLocation', JSON.stringify(loc));
    }
  };

  const updateUser = (userData: any) => {
    setUser(userData);
    localStorage.setItem('user', JSON.stringify(userData));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        farmLocation,
        isAuthenticated: !!user,
        isLoading,
        login,
        requestLoginOtp,
        verifyLoginOtp,
        adminLogin,
        register,

        logout,
        updateSettings,
        setFarmLocationLocally,
        updateUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
