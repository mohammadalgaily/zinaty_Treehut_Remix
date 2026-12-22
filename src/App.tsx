import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import {cloudStage} from './lib/stage'
import { AuthProvider, useAuth } from './lib/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';

import Workspace from './catalog/Workspace'
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';

import Calendar from './pages/Calendar';
import ContentLibrary from './pages/ContentLibrary';
import Products from './pages/Products';
import Settings from './pages/Settings';
import BrandSettings from './pages/BrandSettings';
import SuperAdmin from './pages/SuperAdmin';

function ProtectedRoute({children}:{children:React.ReactNode}){
 const {user,loading}=useAuth()
 if(loading)return <p>Tree Hut…</p>
 return user&&!cloudStage?<>{children}</>:<Navigate to="/login" replace/>
}
function Admin(){
 return useAuth().admin?<SuperAdmin/>:<Navigate to="/" replace/>
}
function Stage(){
 const {user,loading}=useAuth()
 if(loading)return <p>Tree Hut…</p>
 return <Workspace key={user?.uid||'local'}/>
}
export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            
            <Route path="/" element={<Layout/>}>
              <Route index element={<Stage/>}/>
              {['bulk-create','library','calendar','products','brand-settings','settings','super-admin'].map(p=><Route key={p} path={p} element={<Stage/>}/>)}
            </Route>
            <Route path="/workspace" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }>
              <Route index element={<Dashboard />} />
              <Route path="bulk-create" element={<Navigate to="/bulk-create" replace/>} />
              <Route path="calendar" element={<Calendar />} />
              <Route path="library" element={<ContentLibrary />} />
              <Route path="products" element={<Products />} />
              <Route path="brand-settings" element={<BrandSettings />} />
              <Route path="settings" element={<Settings />} />
              <Route path="super-admin" element={<Admin />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
