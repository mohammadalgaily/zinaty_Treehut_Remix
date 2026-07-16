import React, { useState, useEffect } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { motion } from 'framer-motion';
import { Save, Loader2, Upload, Palette, Type, FileText } from 'lucide-react';

export default function BrandSettings() {
  const [guidelinesText, setGuidelinesText] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [colors, setColors] = useState<string[]>(['#000000', '#FFFFFF']);
  const [fonts, setFonts] = useState<string[]>(['Inter']);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });

  useEffect(() => {
    const fetchBrandSettings = async (userId: string) => {
      try {
        const docRef = doc(db, 'brandSettings', userId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setGuidelinesText(data.guidelinesText || '');
          setLogoUrl(data.logoUrl || '');
          setColors(data.colors || ['#000000', '#FFFFFF']);
          setFonts(data.fonts || ['Inter']);
        }
      } catch (error: any) {
        if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
          setMessage({ text: 'لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.', type: 'error' });
        } else {
          try {
            handleFirestoreError(error, OperationType.GET, 'brandSettings');
          } catch (e) {
            console.error(e);
          }
        }
      } finally {
        setIsLoading(false);
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchBrandSettings(user.uid);
      } else {
        setIsLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const handleSave = async () => {
    if (!auth.currentUser) return;
    setIsSaving(true);
    setMessage({ text: '', type: '' });
    try {
      const docRef = doc(db, 'brandSettings', auth.currentUser.uid);
      await setDoc(docRef, {
        userId: auth.currentUser.uid,
        guidelinesText,
        logoUrl,
        colors,
        fonts,
        updatedAt: new Date().toISOString()
      });
      setMessage({ text: 'تم حفظ إعدادات العلامة التجارية بنجاح', type: 'success' });
    } catch (error: any) {
      if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
        setMessage({ text: 'لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.', type: 'error' });
      } else {
        try {
          handleFirestoreError(error, OperationType.WRITE, 'brandSettings');
        } catch (e) {
          console.error(e);
        }
        setMessage({ text: 'حدث خطأ أثناء الحفظ', type: 'error' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setLogoUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8" dir="rtl">
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">هوية العلامة التجارية</h1>
        <p className="text-slate-500 mt-2">قم بإعداد الهوية البصرية والتعليمات الخاصة بعلامتك التجارية لضمان توافق الإعلانات المولدة معها.</p>
      </div>

      {message.text && (
        <div className={`p-4 rounded-xl ${message.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {message.text}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 space-y-8">
        
        {/* Guidelines */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-bold text-slate-800">
            <FileText className="text-emerald-600" />
            <h2>التعليمات والنبرة (Brand Guidelines)</h2>
          </div>
          <textarea
            value={guidelinesText}
            onChange={(e) => setGuidelinesText(e.target.value)}
            placeholder="اكتب هنا تعليمات العلامة التجارية، نبرة الصوت المطلوبة (Tone of Voice)، الكلمات المفتاحية، وما يجب تجنبه..."
            className="w-full h-40 px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none resize-none"
          />
        </div>

        {/* Logo */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-bold text-slate-800">
            <Upload className="text-emerald-600" />
            <h2>الشعار (Logo)</h2>
          </div>
          <div className="flex items-center gap-6">
            <div className="w-32 h-32 border-2 border-dashed border-slate-300 rounded-xl flex items-center justify-center bg-slate-50 overflow-hidden relative">
              {logoUrl ? (
                <img src={logoUrl} alt="Logo" className="w-full h-full object-contain" />
              ) : (
                <span className="text-slate-400 text-sm">لا يوجد شعار</span>
              )}
              <input 
                type="file" 
                accept="image/*" 
                onChange={handleLogoUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </div>
            <div className="text-sm text-slate-500">
              <p>انقر على المربع لرفع شعار جديد.</p>
              <p>يفضل أن يكون بخلفية شفافة (PNG).</p>
            </div>
          </div>
        </div>

        {/* Colors */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-bold text-slate-800">
            <Palette className="text-emerald-600" />
            <h2>الألوان الأساسية</h2>
          </div>
          <div className="flex gap-4 flex-wrap">
            {colors.map((color, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => {
                    const newColors = [...colors];
                    newColors[index] = e.target.value;
                    setColors(newColors);
                  }}
                  className="w-10 h-10 rounded cursor-pointer border-0 p-0"
                />
                <button 
                  onClick={() => setColors(colors.filter((_, i) => i !== index))}
                  className="text-red-500 text-sm hover:underline"
                >
                  حذف
                </button>
              </div>
            ))}
            <button
              onClick={() => setColors([...colors, '#000000'])}
              className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 text-sm font-medium transition-colors"
            >
              + إضافة لون
            </button>
          </div>
        </div>

        {/* Fonts */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-bold text-slate-800">
            <Type className="text-emerald-600" />
            <h2>الخطوط المعتمدة</h2>
          </div>
          <div className="flex gap-4 flex-wrap">
            {fonts.map((font, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  type="text"
                  value={font}
                  onChange={(e) => {
                    const newFonts = [...fonts];
                    newFonts[index] = e.target.value;
                    setFonts(newFonts);
                  }}
                  className="px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none w-32"
                />
                <button 
                  onClick={() => setFonts(fonts.filter((_, i) => i !== index))}
                  className="text-red-500 text-sm hover:underline"
                >
                  حذف
                </button>
              </div>
            ))}
            <button
              onClick={() => setFonts([...fonts, 'Arial'])}
              className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 text-sm font-medium transition-colors"
            >
              + إضافة خط
            </button>
          </div>
        </div>

        <div className="pt-6 border-t border-slate-100 flex justify-end">
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-xl font-bold transition-colors disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
            <span>حفظ الإعدادات</span>
          </button>
        </div>

      </div>
    </div>
  );
}
