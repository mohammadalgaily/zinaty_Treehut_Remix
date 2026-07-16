import React, { useEffect, useState } from 'react';
import { collection, query, getDocs, where } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { Layers, CalendarDays, Package, TrendingUp } from 'lucide-react';
import { motion } from 'framer-motion';

export default function Dashboard() {
  const [stats, setStats] = useState({
    totalCampaigns: 0,
    totalPosts: 0,
    totalProducts: 0,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const fetchStats = async () => {
      if (!auth.currentUser) return;
      try {
        setErrorMsg(null);
        let campaignsSnap, postsSnap, productsSnap;
        try {
          campaignsSnap = await getDocs(query(collection(db, 'campaigns'), where('authorId', '==', auth.currentUser.uid)));
        } catch (err) {
          console.error("Error fetching campaigns:", err);
          throw err;
        }

        try {
          postsSnap = await getDocs(query(collection(db, 'posts'), where('authorId', '==', auth.currentUser.uid)));
        } catch (err) {
          console.error("Error fetching posts:", err);
          throw err;
        }

        try {
          productsSnap = await getDocs(query(collection(db, 'products'), where('authorId', '==', auth.currentUser.uid)));
        } catch (err) {
          console.error("Error fetching products:", err);
          throw err;
        }

        setStats({
          totalCampaigns: campaignsSnap.size,
          totalPosts: postsSnap.size,
          totalProducts: productsSnap.size,
        });
      } catch (error: any) {
        if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
          setErrorMsg("لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.");
        } else {
          try {
            handleFirestoreError(error, OperationType.LIST, 'dashboard_stats');
          } catch (e) {
            console.error(e);
          }
        }
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchStats();
      }
    });

    return () => unsubscribe();
  }, []);

  const statCards = [
    { label: 'حملات الإنتاج', value: stats.totalCampaigns, icon: Layers, color: 'bg-blue-500' },
    { label: 'المنشورات المولدة', value: stats.totalPosts, icon: CalendarDays, color: 'bg-emerald-500' },
    { label: 'المنتجات المسجلة', value: stats.totalProducts, icon: Package, color: 'bg-purple-500' },
    { label: 'معدل الإنجاز', value: '98%', icon: TrendingUp, color: 'bg-orange-500' },
  ];

  return (
    <div className="space-y-8" dir="rtl">
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">لوحة التحكم</h1>
        <p className="text-slate-500 mt-2">نظرة عامة على أداء منصة Treehutshea</p>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center gap-3">
          <svg className="w-6 h-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span className="font-medium">{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {statCards.map((stat, index) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.1 }}
            className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex items-center gap-4"
          >
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-white ${stat.color} shadow-md`}>
              <stat.icon size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">{stat.label}</p>
              <p className="text-2xl font-bold text-slate-900">{stat.value}</p>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
        <h2 className="text-xl font-bold text-slate-800 mb-4">مرحباً بك في منظومة الأتمتة الأساسية</h2>
        <p className="text-slate-600 leading-relaxed max-w-3xl">
          هذا النظام مصمم خصيصاً لتسريع إنتاج المحتوى الإعلاني لسوق مستحضرات التجميل السعودي.
          يمكنك البدء بإنشاء حملة جديدة من خلال <span className="font-semibold text-emerald-600">"إنشاء بالجملة"</span> لتوليد النصوص، الصور، والفيديوهات بضغطة زر.
        </p>
      </div>
    </div>
  );
}
