import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';

import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import BulkCreate from './pages/BulkCreate';
import Calendar from './pages/Calendar';
import ContentLibrary from './pages/ContentLibrary';
import Products from './pages/Products';
import Settings from './pages/Settings';
import BrandSettings from './pages/BrandSettings';
import SuperAdmin from './pages/SuperAdmin';

declare global {
  interface Window {
    aistudio?: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  const [hasKey, setHasKey] = useState<boolean | null>(null);

  useEffect(() => {
    // API key is now handled by the backend, so we assume we have it
    setHasKey(true);
  }, []);

  const handleSelectKey = async () => {
    // This is no longer needed but kept for compatibility if the button is still rendered
    setHasKey(true);
  };

  if (loading || hasKey === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600"></div>
      </div>
    );
  }
  
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasKey) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4" dir="rtl">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-md w-full text-center border border-slate-100">
          <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
            </svg>
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-3">مفتاح API مطلوب</h2>
          <p className="text-slate-600 mb-6 leading-relaxed">
            لاستخدام نماذج توليد الصور والفيديو المتقدمة، يرجى ربط مفتاح API الخاص بك من مشروع Google Cloud مفعل عليه الفوترة.
            <br/><br/>
            <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
              مزيد من المعلومات حول الفوترة
            </a>
          </p>
          <button
            onClick={handleSelectKey}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded-xl transition-colors shadow-md shadow-blue-600/20"
          >
            اختيار مفتاح API
          </button>
        </div>
      </div>
    );
  }
  
  return <>{children}</>;
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            
            <Route path="/" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }>
              <Route index element={<Dashboard />} />
              <Route path="bulk-create" element={<BulkCreate />} />
              <Route path="calendar" element={<Calendar />} />
              <Route path="library" element={<ContentLibrary />} />
              <Route path="products" element={<Products />} />
              <Route path="brand-settings" element={<BrandSettings />} />
              <Route path="settings" element={<Settings />} />
              <Route path="super-admin" element={<SuperAdmin />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
