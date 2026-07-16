import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Layers, 
  CalendarDays, 
  Package, 
  Settings, 
  LogOut,
  Sparkles,
  Palette,
  FileVideo,
  ShieldAlert
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { motion } from 'framer-motion';

export default function Layout() {
  const { user, signOut } = useAuth();

  const navItems = [
    { to: '/', icon: LayoutDashboard, label: 'لوحة التحكم' },
    { to: '/bulk-create', icon: Layers, label: 'إنشاء بالجملة' },
    { to: '/library', icon: FileVideo, label: 'مكتبة المحتوى' },
    { to: '/calendar', icon: CalendarDays, label: 'تقويم النشر' },
    { to: '/products', icon: Package, label: 'المنتجات' },
    { to: '/brand-settings', icon: Palette, label: 'هوية العلامة' },
    { to: '/settings', icon: Settings, label: 'الإعدادات والترقيات' },
    { to: '/super-admin', icon: ShieldAlert, label: 'المدير العام' },
  ];

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden" dir="rtl">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-l border-slate-200 flex flex-col shadow-sm z-10">
        <div className="p-6 flex items-center gap-3">
          <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center text-white shadow-md">
            <Sparkles size={20} />
          </div>
          <div>
            <h1 className="font-bold text-xl text-slate-800 tracking-tight">Treehutshea</h1>
            <p className="text-xs text-slate-500 font-medium">أتمتة إنتاج الإعلانات</p>
          </div>
        </div>

        <nav className="flex-1 px-4 py-4 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 font-medium ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`
              }
            >
              <item.icon size={20} className="shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-100">
          <div className="flex items-center gap-3 px-4 py-3 mb-2 rounded-xl bg-slate-50 border border-slate-100">
            <img 
              src={user?.photoURL || `https://ui-avatars.com/api/?name=${user?.email}&background=random`} 
              alt="User" 
              className="w-8 h-8 rounded-full shadow-sm"
              referrerPolicy="no-referrer"
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-800 truncate">{user?.displayName || 'مستخدم'}</p>
              <p className="text-xs text-slate-500 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={signOut}
            className="flex items-center gap-3 px-4 py-2 w-full text-red-600 hover:bg-red-50 rounded-xl transition-colors font-medium text-sm"
          >
            <LogOut size={18} />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-slate-50/50">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="p-8 max-w-7xl mx-auto"
        >
          <Outlet />
        </motion.div>
      </main>
    </div>
  );
}
