import { APP_BUILD } from '../lib/release';
import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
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
  ShieldAlert,
  ChevronLeft,
  Menu,
  X
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { motion, AnimatePresence } from 'framer-motion';

export default function Layout() {
  const {user,signOut:exit,admin}=useAuth(); const nav=useNavigate();const signOut=()=>user?exit():nav('/settings');
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('sidebar_collapsed');
      return saved ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredTop, setHoveredTop] = useState<number>(0);

  const toggleCollapse = () => {
    setIsCollapsed((prev: boolean) => {
      const newVal = !prev;
      try {
        localStorage.setItem('sidebar_collapsed', JSON.stringify(newVal));
      } catch (err) {
        console.error(err);
      }
      return newVal;
    });
  };

  const navItems = [
    { to: '/', icon: LayoutDashboard, label: 'لوحة التحكم' },
    { to: '/bulk-create', icon: Layers, label: 'إنشاء بالجملة' },
    { to: '/library', icon: FileVideo, label: 'مكتبة المحتوى' },
    { to: '/calendar', icon: CalendarDays, label: 'تقويم النشر' },
    { to: '/products', icon: Package, label: 'المنتجات' },
    { to: '/brand-settings', icon: Palette, label: 'هوية العلامة' },
    { to: '/settings', icon: Settings, label: 'الإعدادات والترقيات' },
    { to: '/super-admin', icon: ShieldAlert, label: admin?'المدير العام':'معاينة التحديثات' },
  ];

  return (
    <div className="flex flex-col md:flex-row h-screen bg-slate-50 overflow-hidden" dir="rtl">
      {/* Mobile Sticky Top Header */}
      <div className="md:hidden flex items-center justify-between p-4 bg-white border-b border-slate-200 shadow-sm sticky top-0 z-30">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center text-white shadow">
            <Sparkles size={16} />
          </div>
          <div>
            <span className="font-bold text-lg text-slate-800 block leading-tight">Treehutshea <bdi dir="ltr" className="text-[10px] font-medium text-slate-500" title="إصدار التطبيق">{APP_BUILD}</bdi></span>
            <span className="text-[10px] text-slate-500 block">أتمتة إنتاج الإعلانات</span>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(true)}
          className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
        >
          <Menu size={22} />
        </button>
      </div>

      {/* Mobile Drawer (AnimatePresence slideout) */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.4 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-black z-40 md:hidden"
            />
            {/* Sliding drawer from Right (RTL) */}
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="fixed top-0 right-0 h-full w-64 bg-white shadow-2xl z-50 flex flex-col md:hidden"
            >
              <div className="p-6 flex items-center justify-between border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-emerald-600 rounded-lg flex items-center justify-center text-white shadow">
                    <Sparkles size={18} />
                  </div>
                  <div>
                    <span className="font-bold text-base text-slate-800 block">Treehutshea <bdi dir="ltr" className="text-[10px] font-medium text-slate-500" title="إصدار التطبيق">{APP_BUILD}</bdi></span>
                    <span className="text-[10px] text-slate-500">أتمتة إنتاج الإعلانات</span>
                  </div>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <nav className="flex-1 px-4 py-4 space-y-1 overflow-y-auto">
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 font-medium ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-700 shadow-sm font-semibold'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`
                    }
                  >
                    <item.icon size={20} className="shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </nav>

              <div className="p-4 border-t border-slate-100 bg-slate-50/50">
                <div className="flex items-center gap-3 px-4 py-3 mb-2 rounded-xl bg-white border border-slate-100">
                  <img 
                    src={user?.photoURL || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' fill='%2304795c'/%3E%3Ctext x='10' y='25' fill='white'%3ETH%3C/text%3E%3C/svg%3E" }
                    alt="User" 
                    className="w-8 h-8 rounded-full shadow-sm"
                    referrerPolicy="no-referrer"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800 truncate">{user?.displayName || 'مساحة محلية'}</p>
                    <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    signOut();
                  }}
                  className="flex items-center gap-3 px-4 py-2 w-full text-red-600 hover:bg-red-50 rounded-xl transition-colors font-medium text-sm cursor-pointer"
                >
                  <LogOut size={18} />
                  <span>{user?'تسجيل الخروج':'الإعدادات'}</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Desktop Collapsible Navigation Rail (Paradigm 1) */}
      <motion.aside
        animate={{ width: isCollapsed ? 80 : 256 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="hidden md:flex bg-white border-l border-slate-200 flex-col shadow-sm z-20 relative h-full select-none"
      >
        {/* Toggle Collapse Button on Sidebar Edge */}
        <button
          onClick={toggleCollapse}
          className="absolute -left-3 top-8 w-6 h-6 bg-white border border-slate-200 text-slate-600 rounded-full flex items-center justify-center shadow-sm hover:bg-slate-50 hover:text-slate-900 transition-all z-30 cursor-pointer"
          title={isCollapsed ? 'توسيع القائمة (RTL)' : 'طي القائمة (RTL)'}
        >
          <ChevronLeft 
            size={14} 
            className={`transform transition-transform duration-300 ${isCollapsed ? 'rotate-180' : ''}`} 
          />
        </button>

        {/* Sidebar Header */}
        <div className={`p-5 shrink-0 flex items-center gap-3 ${isCollapsed ? 'justify-center px-2 py-5' : ''}`}>
          <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center text-white shadow-md shrink-0">
            <Sparkles size={20} />
          </div>
          {!isCollapsed && (
            <motion.div
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="flex flex-col min-w-0"
            >
              <h1 className="font-bold text-xl text-slate-800 tracking-tight truncate">Treehutshea <bdi dir="ltr" className="text-[10px] font-medium text-slate-500" title="إصدار التطبيق">{APP_BUILD}</bdi></h1>
              <p className="text-xs text-slate-500 font-medium truncate">أتمتة إنتاج الإعلانات</p>
            </motion.div>
          )}
        </div>

        {/* Navigation Items with Invisible Custom Scrollbar */}
        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto no-scrollbar">
          {navItems.map((item, index) => {
            return (
              <div
                key={item.to}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredIndex(index);
                  setHoveredTop(rect.top + rect.height / 2);
                }}
                onMouseLeave={() => setHoveredIndex(null)}
              >
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-200 font-medium ${
                      isCollapsed 
                        ? 'justify-center px-0 w-10 h-10 mx-auto' 
                        : ''
                    } ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-700 shadow-sm font-semibold'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`
                  }
                >
                  <item.icon size={20} className="shrink-0" />
                  {!isCollapsed && (
                    <motion.span
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="truncate text-sm"
                    >
                      {item.label}
                    </motion.span>
                  )}
                </NavLink>
              </div>
            );
          })}
        </nav>

        {/* User Profile & Logout Segment (Pinned at Bottom) */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/30 shrink-0 mt-auto">
          <div className={`flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 ${
            isCollapsed ? 'p-1.5 justify-center' : 'px-3.5 py-2.5 mb-2'
          }`}>
            <img 
              src={user?.photoURL || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' fill='%2304795c'/%3E%3Ctext x='10' y='25' fill='white'%3ETH%3C/text%3E%3C/svg%3E" }
              alt="User" 
              className="w-8 h-8 rounded-full shadow-sm shrink-0"
              referrerPolicy="no-referrer"
            />
            {!isCollapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800 truncate">{user?.displayName || 'مساحة محلية'}</p>
                <p className="text-xs text-slate-500 truncate">{user?.email}</p>
              </div>
            )}
          </div>
          
          {/* Dynamic Logout representation */}
          {isCollapsed ? (
            <div 
              className="mt-2"
              onMouseEnter={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredIndex(-1);
                setHoveredTop(rect.top + rect.height / 2);
              }}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <button
                onClick={signOut}
                className="flex items-center justify-center w-10 h-10 mx-auto text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
              >
                <LogOut size={18} />
              </button>
            </div>
          ) : (
            <button
              onClick={signOut}
              className="flex items-center gap-3 px-3.5 py-2 w-full text-red-600 hover:bg-red-50 rounded-xl transition-colors font-semibold text-sm mt-1 cursor-pointer"
            >
              <LogOut size={18} />
              <span>{user?'تسجيل الخروج':'الإعدادات'}</span>
            </button>
          )}
        </div>

        {/* Global Fixed Floating Tooltip (Bypasses nav overflow-y-auto clipping) */}
        <AnimatePresence>
          {isCollapsed && hoveredIndex !== null && (
            <motion.div
              initial={{ opacity: 0, x: 12, scale: 0.95 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 12, scale: 0.95 }}
              transition={{ duration: 0.15 }}
              style={{ top: `${hoveredTop}px` }}
              className={`fixed right-[88px] -translate-y-1/2 ${
                hoveredIndex === -1 ? 'bg-red-600 border-red-500' : 'bg-slate-900 border-slate-800'
              } text-white text-xs px-3.5 py-2 rounded-xl shadow-2xl font-semibold pointer-events-none z-[9999] whitespace-nowrap flex items-center border`}
            >
              <span>{hoveredIndex === -1 ? (user?'تسجيل الخروج':'الإعدادات') : navItems[hoveredIndex]?.label}</span>
              {/* Arrow pointing directly to the sidebar icon on the right */}
              <div 
                className={`absolute -right-1.5 top-1/2 -translate-y-1/2 border-y-[5px] border-l-[6px] border-y-transparent ${
                  hoveredIndex === -1 ? 'border-l-red-600' : 'border-l-slate-900'
                }`} 
              />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.aside>

      {/* Main Content Pane */}
      <main className="flex-1 min-w-0 overflow-y-auto bg-slate-50/50">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="p-4 md:p-8 max-w-7xl mx-auto"
        >
          <Outlet />
        </motion.div>
      </main>
    </div>
  );
}
