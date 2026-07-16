import { runOrchestrator, resumeOrchestrator, OrchestrationContext } from '../services/orchestrator';
import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, addDoc, updateDoc, doc, serverTimestamp, getDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { generatePostContent, generateImage, generateVideo, generateSchedule } from '../lib/gemini';
import { IMAGE_MODELS, VIDEO_MODELS } from '../lib/constants';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, ChevronLeft, ChevronRight, Package, Calendar, Wand2, Image as ImageIcon, Video, Loader2, Upload, MessageSquare, Settings2, Eye, X, Send } from 'lucide-react';

interface Product {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  imageUrls?: string[];
}

interface GeneratedPrompt {
  id: string;
  productId: string;
  productName: string;
  platform: string;
  idea: string;
  scenario: string;
  script: string;
  imagePrompt: string;
  videoPrompt: string;
}

export default function BulkCreate() {
  const [step, setStep] = useState(1);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [numPosts, setNumPosts] = useState(1);
  const [isSchedulingActive, setIsSchedulingActive] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<"1:1" | "9:16" | "16:9">("9:16");
  const [productionEngine, setProductionEngine] = useState<'standard' | 'seedance'>('seedance');
  const [videoModel, setVideoModel] = useState<string>('gemini-omni-flash-preview');
  const [imageModel, setImageModel] = useState<string>('');
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [reviewPrompts, setReviewPrompts] = useState(true);
  const [brandGuidelines, setBrandGuidelines] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<{role: 'user' | 'ai', text: string}[]>([
    { role: 'ai', text: 'مرحباً! أنا مساعدك الذكي. يمكنك إخباري بما تريد إنشاؤه، مثلاً: "أريد 5 منشورات لمنتج سيروم فيتامين سي على تيك توك الأسبوع القادم".' }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const userMsg = chatInput;
    setChatMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      let userApiKey = null;
      if (auth.currentUser) {
        const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
        if (userDoc.exists() && userDoc.data().geminiApiKey) {
          userApiKey = userDoc.data().geminiApiKey;
        }
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({ message: userMsg })
      });

      if (!response.ok) {
        throw new Error('Failed to fetch chat response');
      }

      const parsed = await response.json();
      let aiResponse = 'تم تحديث الإعدادات بناءً على طلبك:\n';
      
      if (parsed.numPosts) {
        setNumPosts(parsed.numPosts);
        aiResponse += `- عدد المنشورات: ${parsed.numPosts}\n`;
      }
      if (parsed.aspectRatio) {
        setAspectRatio(parsed.aspectRatio);
        aiResponse += `- الأبعاد: ${parsed.aspectRatio}\n`;
      }
      if (parsed.reviewPrompts !== undefined) {
        setReviewPrompts(parsed.reviewPrompts);
        aiResponse += `- مراجعة المطالبات: ${parsed.reviewPrompts ? 'نعم' : 'لا'}\n`;
      }

      if (aiResponse === 'تم تحديث الإعدادات بناءً على طلبك:\n') {
        aiResponse = 'لم أتمكن من استخراج إعدادات محددة من طلبك. هل يمكنك التوضيح أكثر؟';
      }

      setChatMessages(prev => [...prev, { role: 'ai', text: aiResponse }]);
    } catch (error) {
      console.error("Chat error:", error);
      setChatMessages(prev => [...prev, { role: 'ai', text: 'عذراً، حدث خطأ أثناء معالجة طلبك.' }]);
    } finally {
      setIsChatLoading(false);
    }
  };
  const [progress, setProgress] = useState({ current: 0, total: 0, status: '' });
  const [generatedPrompts, setGeneratedPrompts] = useState<GeneratedPrompt[]>([]);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async (user: any) => {
      try {
        // Fetch products
        const q = query(collection(db, 'products'));
        const snapshot = await getDocs(q);
        const fetchedProducts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product));
        
        if (fetchedProducts.length === 0) {
          const defaultProducts = [
            {
              name: 'مقشر السكر بجوز الهند (Coco Colada)',
              description: 'مقشر السكر اللطيف برائحة جوز الهند الاستوائية للحصول على بشرة ناعمة ومشرقة.',
              category: 'scrub',
              imageUrls: ['https://images.unsplash.com/photo-1608248597279-f99d160bfcbc?auto=format&fit=crop&w=600&q=80'],
              createdAt: new Date().toISOString(),
              authorId: user.uid
            },
            {
              name: 'مقشر السكر بالورد المغربي (Moroccan Rose)',
              description: 'مقشر السكر بزيت الورد المغربي وزيت الأركان لترطيب عميق ورائحة زهرية ساحرة.',
              category: 'scrub',
              imageUrls: ['https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80'],
              createdAt: new Date().toISOString(),
              authorId: user.uid
            },
            {
              name: 'زبدة الجسم بفيتامين سي (Vitamin C Body Butter)',
              description: 'زبدة جسم غنية بفيتامين سي والنياسيناميد لتفتيح البشرة وترطيبها طوال اليوم.',
              category: 'butter',
              imageUrls: ['https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19?auto=format&fit=crop&w=600&q=80'],
              createdAt: new Date().toISOString(),
              authorId: user.uid
            }
          ];
          const added = [];
          for (const prod of defaultProducts) {
            const docRef = await addDoc(collection(db, 'products'), prod);
            added.push({ id: docRef.id, ...prod });
          }
          setProducts(added);
        } else {
          setProducts(fetchedProducts);
        }

        // Fetch brand settings
        const brandDoc = await getDoc(doc(db, 'brandSettings', user.uid));
        if (brandDoc.exists()) {
          setBrandGuidelines(brandDoc.data().guidelinesText || '');
        }

        // Fetch global AI settings
        const settingsDoc = await getDoc(doc(db, 'settings', 'ai_models'));
        if (settingsDoc.exists()) {
          const settings = settingsDoc.data();
          if (settings.defaultImageModel) setImageModel(settings.defaultImageModel);
          if (settings.defaultVideoModel) setVideoModel(settings.defaultVideoModel);
        }
      } catch (error: any) {
        if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
          setQuotaError("لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.");
        } else {
          try {
            handleFirestoreError(error, OperationType.LIST, 'products/brandSettings');
          } catch (e) {
            console.error(e);
          }
        }
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchData(user);
      }
    });

    return () => unsubscribe();
  }, []);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const csvText = event.target?.result as string;
        const lines = csvText.split('\n');
        // Assuming CSV format: name,description,imageUrl
        const newProducts = [];
        
        // Skip header row if it exists (checking if first line contains 'name')
        const startIndex = lines[0].toLowerCase().includes('name') ? 1 : 0;

        for (let i = startIndex; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          
          // Simple CSV parsing (doesn't handle commas inside quotes perfectly, but good enough for basic use)
          const [name, description, imageUrl] = line.split(',').map(item => item.trim());
          
          if (name && description) {
            const productData = {
              name,
              description,
              imageUrl: imageUrl || '',
              createdAt: new Date().toISOString(),
              authorId: auth.currentUser?.uid
            };
            
            const docRef = await addDoc(collection(db, 'products'), productData);
            newProducts.push({ id: docRef.id, ...productData });
          }
        }
        
        if (newProducts.length > 0) {
          setProducts(prev => [...newProducts, ...prev]);
          alert(`تم إضافة ${newProducts.length} منتج بنجاح!`);
        }
      } catch (error) {
        console.error("Error parsing CSV:", error);
        alert("حدث خطأ أثناء قراءة الملف. يرجى التأكد من صيغة CSV.");
      }
    };
    reader.readAsText(file);
    // Reset input
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleProduct = (id: string) => {
    setSelectedProducts(prev => 
      prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]
    );
  };

  const handleGeneratePrompts = async () => {
    if (!auth.currentUser || selectedProducts.length === 0) return;
    
    setIsGenerating(true);
    setStep(3); // Move to loading/review step
    setProgress({ current: 0, total: numPosts, status: 'تهيئة الحملة وتوليد الأفكار...' });

    try {
      // 1. Create Campaign
      const campRef = await addDoc(collection(db, 'campaigns'), {
        name: `حملة ${new Date().toLocaleDateString('ar-SA')}`,
        productIds: selectedProducts,
        platforms: [aspectRatio],
        reviewPrompts,
        startDate: isSchedulingActive ? (dateRange.start || new Date().toISOString()) : '',
        endDate: isSchedulingActive ? (dateRange.end || new Date(Date.now() + 14*24*60*60*1000).toISOString()) : '',
        numberOfPosts: numPosts,
        status: reviewPrompts ? 'reviewing_prompts' : 'generating',
        createdAt: new Date().toISOString(),
        authorId: auth.currentUser.uid
      });
      
      const campId = campRef.id;
      setCampaignId(campId);

      const selectedProdsData = products.filter(p => selectedProducts.includes(p.id));

      const context: OrchestrationContext = {
        campaignId: campId,
        products: selectedProdsData,
        platforms: [aspectRatio],
        numPosts,
        aspectRatio,
        engine: productionEngine,
        imageModel,
        videoModel,
        additionalInstructions,
        brandGuidelines,
        reviewPrompts,
        startDate: isSchedulingActive ? (dateRange.start || new Date().toISOString()) : undefined,
        endDate: isSchedulingActive ? (dateRange.end || new Date(Date.now() + 14*24*60*60*1000).toISOString()) : undefined,
        onProgress: setProgress,
        onPromptsGenerated: setGeneratedPrompts
      };

      const result = await runOrchestrator(context);

      if (result.status === 'paused_for_review') {
        setIsGenerating(false);
      } else if (result.status === 'completed') {
        setStep(4);
        setIsGenerating(false);
      }
    } catch (error: any) {
      console.error("Orchestrator failed:", error);
      alert(error.message || "حدث خطأ أثناء التوليد.");
      setIsGenerating(false);
      setStep(2); // Return to config step
    }
  };

  const handleGenerateMedia = async (promptsToGenerate: GeneratedPrompt[] = generatedPrompts, campId: string = campaignId!) => {
    if (!auth.currentUser || !campId || promptsToGenerate.length === 0) return;
    
    setIsGenerating(true);
    
    try {
      if (reviewPrompts) {
        await updateDoc(doc(db, 'campaigns', campId), { status: 'generating' });
      }

      const selectedProdsData = products.filter(p => selectedProducts.includes(p.id));
      const context: OrchestrationContext = {
        campaignId: campId,
        products: selectedProdsData,
        platforms: [aspectRatio],
        numPosts,
        aspectRatio,
        engine: productionEngine,
        imageModel,
        videoModel,
        brandGuidelines,
        reviewPrompts,
        onProgress: setProgress
      };

      await resumeOrchestrator(promptsToGenerate, context);
      setStep(4);
    } catch (error) {
      console.error("Media generation failed:", error);
      alert("حدث خطأ أثناء توليد الوسائط.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePromptEdit = (index: number, field: keyof GeneratedPrompt, value: string) => {
    const newPrompts = [...generatedPrompts];
    newPrompts[index] = { ...newPrompts[index], [field]: value };
    setGeneratedPrompts(newPrompts);
  };

  return (
    <div className="max-w-7xl mx-auto flex gap-6 relative" dir="rtl">
      <div className={`flex-1 transition-all duration-300 ${isChatOpen ? 'ml-80' : ''} space-y-8`}>
        <div className="flex justify-between items-end">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">الإنتاج بالجملة</h1>
            <p className="text-slate-500 mt-2">قم بتوليد وجدولة محتوى متكامل لعدة منتجات بضغطة زر</p>
          </div>
          
          <button 
            onClick={() => setIsChatOpen(!isChatOpen)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${
              isChatOpen ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
            }`}
          >
            <MessageSquare size={18} />
            <span>مساعد الذكاء الاصطناعي</span>
          </button>
        </div>

      {/* Stepper */}
      <div className="flex items-center justify-between mb-8 relative">
        <div className="absolute left-0 right-0 top-1/2 h-0.5 bg-slate-200 -z-10"></div>
        {[
          { num: 1, label: 'المنتجات', icon: Package },
          { num: 2, label: 'الإعدادات', icon: Settings2 },
          { num: 3, label: 'المراجعة', icon: Eye },
          { num: 4, label: 'النتيجة', icon: CheckCircle2 }
        ].map((s) => (
          <div key={s.num} className="flex flex-col items-center gap-2 bg-slate-50 px-4">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center border-2 font-bold transition-colors ${
              step >= s.num ? 'bg-emerald-600 border-emerald-600 text-white shadow-md shadow-emerald-600/20' : 'bg-white border-slate-300 text-slate-400'
            }`}>
              {s.icon && step < s.num ? <s.icon size={18} /> : (step > s.num ? <CheckCircle2 size={20} /> : s.num)}
            </div>
            <span className={`text-sm font-medium ${step >= s.num ? 'text-slate-900' : 'text-slate-400'}`}>{s.label}</span>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 min-h-[400px]">
        {quotaError && (
          <div className="mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center gap-3">
            <svg className="w-6 h-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span className="font-medium">{quotaError}</span>
          </div>
        )}
        <AnimatePresence mode="wait">
          {step === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="flex justify-between items-center">
                <h2 className="text-xl font-bold text-slate-800">اختر المنتجات المراد التسويق لها</h2>
                <div className="flex items-center gap-2">
                  <input 
                    type="file" 
                    accept=".csv" 
                    ref={fileInputRef} 
                    onChange={handleFileUpload} 
                    className="hidden" 
                  />
                  <button 
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-2 text-emerald-600 bg-emerald-50 px-4 py-2 rounded-lg font-medium hover:bg-emerald-100 transition-colors"
                  >
                    <Upload size={18} />
                    <span>رفع منتجات بالجملة (CSV)</span>
                  </button>
                </div>
              </div>
              
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {products.map(product => (
                  <div
                    key={product.id}
                    onClick={() => toggleProduct(product.id)}
                    className={`cursor-pointer rounded-xl border-2 p-4 transition-all ${
                      selectedProducts.includes(product.id)
                        ? 'border-emerald-500 bg-emerald-50 shadow-sm'
                        : 'border-slate-100 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                        selectedProducts.includes(product.id) ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300'
                      }`}>
                        {selectedProducts.includes(product.id) && <CheckCircle2 size={14} />}
                      </div>
                      {product.imageUrls?.[0] || product.imageUrl ? (
                        <img src={product.imageUrls?.[0] || product.imageUrl} alt={product.name} className="w-12 h-12 rounded-lg object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-slate-200 flex items-center justify-center text-slate-400">
                          <ImageIcon size={20} />
                        </div>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-800 text-sm line-clamp-1">{product.name}</h3>
                  </div>
                ))}
              </div>
              
              <div className="flex justify-end pt-6 border-t border-slate-100">
                <button
                  onClick={() => setStep(2)}
                  disabled={selectedProducts.length === 0}
                  className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white px-6 py-2.5 rounded-xl font-medium transition-colors"
                >
                  <span>التالي</span>
                  <ChevronLeft size={20} />
                </button>
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
            >
              <h2 className="text-xl font-bold text-slate-800">إعدادات النشر والتوليد</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">عدد المنشورات المطلوبة</label>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={numPosts}
                      onChange={(e) => setNumPosts(parseInt(e.target.value) || 1)}
                      className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-lg font-medium"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">أبعاد الفيديو / الصورة</label>
                    <select
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as any)}
                      className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                    >
                      <option value="9:16">9:16 (تيك توك، ريلز، سناب شات)</option>
                      <option value="1:1">1:1 (إنستجرام بوست)</option>
                      <option value="16:9">16:9 (يوتيوب بالعرض)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">محرك الإنتاج الذكي</label>
                    <div className="px-4 py-3 bg-slate-100 border border-slate-200 rounded-xl text-slate-600 font-medium cursor-not-allowed">
                      الإنتاج الموجه (Seedance Director) - نشط حالياً
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">نموذج توليد الصور</label>
                      <select
                        value={imageModel}
                        onChange={(e) => setImageModel(e.target.value)}
                        className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                      >
                        {IMAGE_MODELS.map(m => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">نموذج توليد الفيديو</label>
                      <select
                        value={videoModel}
                        onChange={(e) => setVideoModel(e.target.value)}
                        className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                      >
                        {VIDEO_MODELS.map(m => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <label className="block text-sm font-medium text-slate-700">تعليمات إضافية للمُخرج (AI Instructions)</label>
                    <textarea
                      placeholder="مثال: استخدم قالب 'سنفرة تقليدية 1' لجميع المنتجات، أو اجعل الألوان دافئة جداً..."
                      value={additionalInstructions}
                      onChange={(e) => setAdditionalInstructions(e.target.value)}
                      className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px] text-sm"
                    />
                    <p className="text-xs text-slate-500">سيقوم الوكيل الذكي بتحليل تعليماتك واختيار القوالب المناسبة بناءً عليها.</p>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={reviewPrompts}
                        onChange={(e) => setReviewPrompts(e.target.checked)}
                        className="w-5 h-5 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                      />
                      <div>
                        <span className="block font-medium text-slate-800">مراجعة المطالبات قبل التوليد</span>
                        <span className="text-xs text-slate-500">يتيح لك تعديل النصوص والأفكار قبل توليد الصور والفيديو</span>
                      </div>
                    </label>
                  </div>
                  
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <label className="text-sm font-medium text-slate-700">الجدولة التلقائية بالذكاء الاصطناعي</label>
                      <label className="relative inline-flex items-center cursor-pointer ml-auto">
                        <input type="checkbox" className="sr-only peer" checked={isSchedulingActive} onChange={(e) => setIsSchedulingActive(e.target.checked)} />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                      </label>
                    </div>
                    <div className={`p-4 rounded-xl border flex items-start gap-3 transition-colors ${isSchedulingActive ? 'bg-emerald-50 border-emerald-100' : 'bg-slate-50 border-slate-200 opacity-60 pointer-events-none'}`}>
                      <Calendar className={`${isSchedulingActive ? 'text-emerald-600' : 'text-slate-400'} shrink-0 mt-0.5`} size={20} />
                      <div className="w-full">
                        <h4 className={`font-medium ${isSchedulingActive ? 'text-emerald-800' : 'text-slate-600'} text-sm mb-3`}>نطاق الحملة الزمنية</h4>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className={`block text-xs font-medium ${isSchedulingActive ? 'text-emerald-700' : 'text-slate-500'} mb-1`}>من تاريخ</label>
                            <input
                              type="date"
                              value={dateRange.start}
                              onChange={(e) => setDateRange({...dateRange, start: e.target.value})}
                              className={`w-full px-3 py-2 border ${isSchedulingActive ? 'border-emerald-200 focus:ring-emerald-500' : 'border-slate-200 focus:ring-slate-500'} rounded-lg focus:ring-1 outline-none text-sm bg-white`}
                              disabled={!isSchedulingActive}
                            />
                          </div>
                          <div>
                            <label className={`block text-xs font-medium ${isSchedulingActive ? 'text-emerald-700' : 'text-slate-500'} mb-1`}>إلى تاريخ</label>
                            <input
                              type="date"
                              value={dateRange.end}
                              onChange={(e) => setDateRange({...dateRange, end: e.target.value})}
                              className={`w-full px-3 py-2 border ${isSchedulingActive ? 'border-emerald-200 focus:ring-emerald-500' : 'border-slate-200 focus:ring-slate-500'} rounded-lg focus:ring-1 outline-none text-sm bg-white`}
                              disabled={!isSchedulingActive}
                            />
                          </div>
                        </div>
                        <p className={`text-xs mt-3 ${isSchedulingActive ? 'text-emerald-600/80' : 'text-slate-500/80'}`}>سيقوم النظام تلقائياً باقتراح أفضل أوقات النشر خلال هذه الفترة بناءً على المنصات المختارة.</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {!isGenerating ? (
                <div className="flex justify-between pt-8 border-t border-slate-100">
                  <button
                    onClick={() => setStep(1)}
                    className="flex items-center gap-2 text-slate-600 hover:bg-slate-100 px-6 py-2.5 rounded-xl font-medium transition-colors"
                  >
                    <ChevronRight size={20} />
                    <span>السابق</span>
                  </button>
                  <button
                    onClick={handleGeneratePrompts}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white px-8 py-3 rounded-xl font-bold transition-colors shadow-lg shadow-emerald-600/30"
                  >
                    <Wand2 size={20} />
                    <span>{reviewPrompts ? 'توليد الأفكار للمراجعة' : 'بدء التوليد الكامل'}</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8">
                  <Loader2 size={40} className="text-emerald-600 animate-spin mb-4" />
                  <p className="text-emerald-600 font-medium">{progress.status}</p>
                  <div className="w-full max-w-md bg-slate-100 rounded-full h-3 mt-4 overflow-hidden">
                    <div 
                      className="bg-emerald-600 h-full transition-all duration-500 ease-out"
                      style={{ width: `${(progress.current / progress.total) * 100}%` }}
                    ></div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {step === 3 && (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="flex justify-between items-center">
                <h2 className="text-xl font-bold text-slate-800">مراجعة الأفكار والمطالبات</h2>
                <span className="bg-emerald-100 text-emerald-700 px-3 py-1 rounded-full text-sm font-medium">
                  {generatedPrompts.length} منشورات
                </span>
              </div>
              
              <div className="space-y-6 max-h-[60vh] overflow-y-auto pr-2">
                {generatedPrompts.map((prompt, index) => (
                  <div key={prompt.id} className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex justify-between items-center border-b border-slate-200 pb-3">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <h3 className="font-bold text-slate-800 truncate" title={prompt.productName}>{prompt.productName}</h3>
                        <span className="text-xs font-medium bg-slate-200 text-slate-700 px-2 py-1 rounded-md shrink-0 truncate max-w-[150px]" title={prompt.platform}>{prompt.platform}</span>
                      </div>
                      <button 
                        onClick={async () => {
                          const newPrompts = [...generatedPrompts];
                          const product = products.find(p => p.id === prompt.productId);
                          if (product) {
                            try {
                              const content = await generatePostContent(product.name, product.description, prompt.platform.split(', '), brandGuidelines);
                              newPrompts[index] = { ...prompt, ...content };
                              setGeneratedPrompts(newPrompts);
                            } catch (e) {
                              console.error(e);
                            }
                          }
                        }}
                        className="text-xs text-emerald-600 hover:text-emerald-700 font-medium flex items-center gap-1 bg-emerald-50 px-2 py-1 rounded-md transition-colors"
                      >
                        <Wand2 size={14} />
                        إعادة توليد
                      </button>
                    </div>
                    
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">الفكرة</label>
                      <input 
                        type="text" 
                        value={prompt.idea}
                        onChange={(e) => handlePromptEdit(index, 'idea', e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">السيناريو</label>
                      <textarea 
                        value={prompt.scenario}
                        onChange={(e) => handlePromptEdit(index, 'scenario', e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none min-h-[60px]"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">النص (Script)</label>
                      <textarea 
                        value={prompt.script}
                        onChange={(e) => handlePromptEdit(index, 'script', e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none min-h-[60px]"
                      />
                    </div>
                    
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">وصف الصورة (Image Prompt)</label>
                      <textarea 
                        value={prompt.imagePrompt}
                        onChange={(e) => handlePromptEdit(index, 'imagePrompt', e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none min-h-[60px]"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">وصف تحريك الفيديو (Video Prompt)</label>
                      <textarea 
                        value={prompt.videoPrompt || ''}
                        onChange={(e) => handlePromptEdit(index, 'videoPrompt', e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none min-h-[60px]"
                        dir="ltr"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {!isGenerating ? (
                <div className="flex justify-between pt-6 border-t border-slate-100">
                  <button
                    onClick={() => setStep(2)}
                    className="flex items-center gap-2 text-slate-600 hover:bg-slate-100 px-6 py-2.5 rounded-xl font-medium transition-colors"
                  >
                    <ChevronRight size={20} />
                    <span>السابق</span>
                  </button>
                  <button
                    onClick={() => campaignId && handleGenerateMedia(generatedPrompts, campaignId)}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-xl font-bold transition-colors shadow-lg shadow-emerald-600/30"
                  >
                    <Wand2 size={20} />
                    <span>اعتماد وتوليد الوسائط</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8">
                  <Loader2 size={40} className="text-emerald-600 animate-spin mb-4" />
                  <p className="text-emerald-600 font-medium">{progress.status}</p>
                  <div className="w-full max-w-md bg-slate-100 rounded-full h-3 mt-4 overflow-hidden">
                    <div 
                      className="bg-emerald-600 h-full transition-all duration-500 ease-out"
                      style={{ width: `${(progress.current / progress.total) * 100}%` }}
                    ></div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {step === 4 && (
            <motion.div
              key="step4"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center justify-center py-12 text-center"
            >
              <div className="w-24 h-24 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-6">
                <CheckCircle2 size={48} />
              </div>
              <h2 className="text-3xl font-bold text-slate-800 mb-4">تم التوليد والجدولة بنجاح!</h2>
              <p className="text-slate-600 mb-8 max-w-md">
                تم إنشاء جميع المنشورات وجدولتها تلقائياً باستخدام الذكاء الاصطناعي. يمكنك مراجعتها وتعديلها في تقويم النشر.
              </p>
              <button
                onClick={() => window.location.href = '/calendar'}
                className="bg-slate-900 hover:bg-slate-800 text-white px-8 py-3 rounded-xl font-bold transition-colors"
              >
                الذهاب إلى التقويم
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      </div>

      {/* Chat Panel */}
      <AnimatePresence>
        {isChatOpen && (
          <motion.div
            initial={{ x: -320, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -320, opacity: 0 }}
            className="fixed top-0 left-0 bottom-0 w-80 bg-white border-r border-slate-200 shadow-2xl z-50 flex flex-col"
          >
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-2 text-emerald-700 font-bold">
                <MessageSquare size={20} />
                <span>المساعد الذكي</span>
              </div>
              <button onClick={() => setIsChatOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X size={20} />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] p-3 rounded-2xl text-sm ${
                    msg.role === 'user' 
                      ? 'bg-emerald-600 text-white rounded-tl-none' 
                      : 'bg-slate-100 text-slate-800 rounded-tr-none whitespace-pre-wrap'
                  }`}>
                    {msg.text}
                  </div>
                </div>
              ))}
              {isChatLoading && (
                <div className="flex justify-start">
                  <div className="bg-slate-100 p-3 rounded-2xl rounded-tr-none flex gap-1">
                    <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                    <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></div>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 bg-white">
              <form onSubmit={handleChatSubmit} className="relative">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="اكتب طلبك هنا..."
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  dir="rtl"
                />
                <button 
                  type="submit"
                  disabled={!chatInput.trim() || isChatLoading}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center bg-emerald-600 text-white rounded-lg disabled:opacity-50 hover:bg-emerald-700 transition-colors"
                >
                  <Send size={14} className="mr-1" />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
