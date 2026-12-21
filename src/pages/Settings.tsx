import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { IMAGE_MODELS, VIDEO_MODELS, DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, normalizeVideoModel } from '../lib/constants';
import { 
  TrendingUp, 
  MessageCircle, 
  Film, 
  SlidersHorizontal, 
  Users, 
  Target, 
  Building2,
  Lock,
  Key,
  Save,
  CheckCircle2,
  Eye,
  EyeOff
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';

export default function Settings() {
  const [apiKey, setApiKey] = useState('');
  const [falApiKey, setFalApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showFalApiKey, setShowFalApiKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  
  const [defaultImageModel, setDefaultImageModel] = useState(DEFAULT_IMAGE_MODEL);
  const [defaultVideoModel, setDefaultVideoModel] = useState(DEFAULT_VIDEO_MODEL);
  const [userRole, setUserRole] = useState('editor');

  useEffect(() => {
    const fetchData = async () => {
      if (!auth.currentUser) return;
      try {
        // Fetch user specific data
        const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
        if (userDoc.exists()) {
          const data = userDoc.data();
          if (data.geminiApiKey) setApiKey(data.geminiApiKey);
          if (data.falApiKey) setFalApiKey(data.falApiKey);
          if (data.role) setUserRole(data.role);
        }

        // Fetch global AI settings
        const settingsDoc = await getDoc(doc(db, 'settings', 'ai_models'));
        if (settingsDoc.exists()) {
          const settings = settingsDoc.data();
          if (settings.defaultImageModel) setDefaultImageModel(settings.defaultImageModel);
          if (settings.defaultVideoModel) setDefaultVideoModel(normalizeVideoModel(settings.defaultVideoModel));
        }
      } catch (error) {
        console.error("Error fetching settings:", error);
      }
    };
    fetchData();
  }, []);

  const handleSaveSettings = async () => {
    if (!auth.currentUser) return;
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      // 1. Save API Key to User Profile
      const userRef = doc(db, 'users', auth.currentUser.uid);
      const userSnap = await getDoc(userRef);
      
      const userUpdates: any = { geminiApiKey: apiKey, falApiKey: falApiKey };
      if (!userSnap.exists() || !userSnap.data().email) userUpdates.email = auth.currentUser.email;
      if (!userSnap.exists() || !userSnap.data().role) userUpdates.role = userRole;
      if (!userSnap.exists() || !userSnap.data().createdAt) userUpdates.createdAt = new Date().toISOString();
      
      await setDoc(userRef, userUpdates, { merge: true });

      // 2. Save Global AI Models if Admin
      if (userRole === 'admin' || userRole === 'super_admin') {
        await setDoc(doc(db, 'settings', 'ai_models'), {
          defaultImageModel,
          defaultVideoModel,
          updatedBy: auth.currentUser.uid,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
      
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (error) {
      console.error("Error saving settings:", error);
      alert("حدث خطأ أثناء حفظ الإعدادات.");
    } finally {
      setIsSaving(false);
    }
  };

  const modules = [
    { id: 'V-01', name: 'محرك تتبع الترندات (Trend tracker)', desc: 'المراقبة الآلية اليومية لتوجهات سوق مستحضرات التجميل وعمل تقرير.', icon: TrendingUp },
    { id: 'V-02', name: 'بوت الاعتماد عبر الجوال', desc: 'نظام موافقات ومراجعات سريع ومرن عبر تيليجرام لإدارة سهلة.', icon: MessageCircle },
    { id: 'V-03', name: 'توليد الفيديوهات الطويلة', desc: 'إنتاج الفيديوهات الطويلة (15 ثانية فأكثر)، إنتاج صوتيات، مزامنة الصوت مع الفيديو.', icon: Film },
    { id: 'V-04', name: 'التحكم في النماذج المستخدمة', desc: 'ميزة متقدمة تتيح للفريق التبديل يدوياً بين نماذج الذكاء الاصطناعي.', icon: SlidersHorizontal },
    { id: 'V-05', name: 'مكتشف المؤثرين', desc: 'أتمتة عملية البحث عن المؤثرين المحليين في السعودية وصياغة رسائل تواصل.', icon: Users },
    { id: 'V-06', name: 'متتبع إعلانات المنافسين', desc: 'تحليل أسبوعي لأبرز 3 منافسين واقتراح استراتيجيات محتوى مضادة.', icon: Target },
    { id: 'V-07', name: 'إدارة العلامات المتعددة', desc: 'تحويل النظام إلى منصة متكاملة لإدارة عدة علامات تجارية من واجهة واحدة.', icon: Building2 },
  ];

  return (
    <div className="space-y-8" dir="rtl">
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">الإعدادات والترقيات</h1>
        <p className="text-slate-500 mt-2">إدارة إعدادات المنصة واستكشاف الوحدات الإضافية (Value Added Modules)</p>
      </div>

      <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
        <h2 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center">
            <Key size={18} />
          </span>
          إعدادات الذكاء الاصطناعي
        </h2>
        
        <div className="max-w-2xl space-y-6">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              مفتاح Gemini API الخاص بك (اختياري)
            </label>
            <p className="text-sm text-slate-500 mb-4">
              إذا كنت تواجه رسائل خطأ تتعلق بالضغط على الخوادم (High Demand) أو انتهاء الحصة (Quota)، يمكنك إدخال مفتاح API الخاص بك. 
              <br/><span className="font-bold text-indigo-600">جديد:</span> يمكنك إدخال <strong>عدة مفاتيح مفصولة بفاصلة (,)</strong>. سيقوم النظام بالتبديل بينها تلقائياً عند انتهاء حصة أحدها لتسريع التوليد وتجاوز القيود!
            </p>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <input
                  type={showApiKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="AIzaSy..., AIzaSy..., AIzaSy..."
                  className="w-full border border-slate-200 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all text-left pr-10"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                  title={showApiKey ? "إخفاء المفاتيح" : "إظهار المفاتيح"}
                >
                  {showApiKey ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <label className="block text-sm font-medium text-slate-700 mb-2">
              مفتاح Fal.AI API الخاص بك (اختياري)
            </label>
            <p className="text-sm text-slate-500 mb-4">
              أدخل مفتاح API الخاص بـ Fal.AI لاستخدامه في توليد وتوليف الفيديوهات والمؤثرات البصرية باستخدام نموذج Seedance 2.0 وغيره.
            </p>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <input
                  type={showFalApiKey ? "text" : "password"}
                  value={falApiKey}
                  onChange={(e) => setFalApiKey(e.target.value)}
                  placeholder="fal_key_..."
                  className="w-full border border-slate-200 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all text-left pr-10"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowFalApiKey(!showFalApiKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                  title={showFalApiKey ? "إخفاء المفاتيح" : "إظهار المفاتيح"}
                >
                  {showFalApiKey ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {(userRole === 'admin' || userRole === 'super_admin') && (
          <div className="mt-8 pt-8 border-t border-slate-100 max-w-4xl">
            <h3 className="text-lg font-bold text-slate-800 mb-6 font-sans">إعدادات النماذج الافتراضية (للمشرفين فقط)</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {/* Image Model */}
              <div className="space-y-4">
                <label className="block text-sm font-bold text-slate-700">النموذج الافتراضي لتوليد الصور</label>
                <div className="space-y-3">
                  {IMAGE_MODELS.map((model) => (
                    <label 
                      key={model.id}
                      className={`block p-4 rounded-xl border-2 cursor-pointer transition-all ${
                        defaultImageModel === model.id 
                          ? 'border-indigo-600 bg-indigo-50' 
                          : 'border-slate-100 bg-slate-50 hover:border-slate-200'
                      }`}
                    >
                      <input 
                        type="radio" 
                        name="imageModel" 
                        className="hidden" 
                        value={model.id}
                        checked={defaultImageModel === model.id}
                        onChange={(e) => setDefaultImageModel(e.target.value)}
                      />
                      <div className="flex justify-between items-center mb-1">
                        <span className={`font-bold text-sm ${defaultImageModel === model.id ? 'text-indigo-900' : 'text-slate-700'}`}>
                          {model.name}
                        </span>
                        {defaultImageModel === model.id && <CheckCircle2 size={16} className="text-indigo-600" />}
                      </div>
                      <p className="text-xs text-slate-500">{model.desc}</p>
                    </label>
                  ))}
                </div>
              </div>

              {/* Video Model */}
              <div className="space-y-4">
                <label className="block text-sm font-bold text-slate-700">النموذج الافتراضي لتوليد الفيديو</label>
                <div className="space-y-3">
                  {VIDEO_MODELS.map((model) => (
                    <label 
                      key={model.id}
                      className={`block p-4 rounded-xl border-2 cursor-pointer transition-all ${
                        defaultVideoModel === model.id 
                          ? 'border-indigo-600 bg-indigo-50' 
                          : 'border-slate-100 bg-slate-50 hover:border-slate-200'
                      }`}
                    >
                      <input 
                        type="radio" 
                        name="videoModel" 
                        className="hidden" 
                        value={model.id}
                        checked={defaultVideoModel === model.id}
                        onChange={(e) => setDefaultVideoModel(e.target.value)}
                      />
                      <div className="flex justify-between items-center mb-1">
                        <span className={`font-bold text-sm ${defaultVideoModel === model.id ? 'text-indigo-900' : 'text-slate-700'}`}>
                          {model.name}
                        </span>
                        {defaultVideoModel === model.id && <CheckCircle2 size={16} className="text-indigo-600" />}
                      </div>
                      <p className="text-xs text-slate-500">{model.desc}</p>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="mt-8 pt-8 flex justify-end">
          <button
            onClick={handleSaveSettings}
            disabled={isSaving}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-10 py-3 rounded-2xl font-bold transition-all shadow-lg shadow-indigo-600/20 flex items-center gap-2 disabled:opacity-70 shrink-0"
          >
            {isSaving ? (
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : saveSuccess ? (
              <>
                <CheckCircle2 size={20} />
                تم حفظ جميع الإعدادات
              </>
            ) : (
              <>
                <Save size={20} />
                حفظ التغييرات
              </>
            )}
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
        <h2 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center">
            <Lock size={18} />
          </span>
          الوحدات الإضافية (ترقيات مستقبلية)
        </h2>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {modules.map((mod, index) => (
            <motion.div
              key={mod.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              className="border border-slate-100 bg-slate-50/50 rounded-xl p-5 hover:border-emerald-200 hover:bg-emerald-50/30 transition-colors group relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-br from-emerald-100/50 to-transparent rounded-bl-full -z-10"></div>
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-lg bg-white shadow-sm border border-slate-100 flex items-center justify-center text-slate-400 group-hover:text-emerald-600 transition-colors shrink-0">
                  <mod.icon size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">{mod.id}</span>
                    <h3 className="font-bold text-slate-800">{mod.name}</h3>
                  </div>
                  <p className="text-sm text-slate-500 leading-relaxed">{mod.desc}</p>
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-100 flex justify-end">
                <button className="text-sm font-medium text-emerald-600 hover:text-emerald-700 bg-emerald-50 px-4 py-1.5 rounded-lg transition-colors">
                  طلب التفعيل
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
