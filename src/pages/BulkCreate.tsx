import Planner from '../catalog/Planner.tsx'
import {apiFetch} from '../lib/apiFetch'
import { runOrchestrator, resumeOrchestrator, OrchestrationContext, TemplateProductPair } from '../services/orchestrator';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { collection, query, getDocs, addDoc, updateDoc, doc, getDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { generatePostContent, generateSeedancePrompts } from '../lib/gemini';
import { IMAGE_MODELS, VIDEO_MODELS, DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, normalizeVideoModel, isSeedanceVideoModel } from '../lib/constants';
import { parseTemplateMetadata, EnrichedTemplate } from '../lib/templateUtils';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Package,
  Calendar,
  Wand2,
  Image as ImageIcon,
  Loader2,
  Upload,
  MessageSquare,
  Settings2,
  Eye,
  X,
  Send,
  Layers,
  Sparkles,
  Clock,
  Film,
  Search,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Star
} from 'lucide-react';

interface Product {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  imageUrls?: string[];
  images?: { local_path?: string; remote_url?: string }[];
  category?: string;
}

interface GeneratedPrompt {
  id: string;
  productId: string;
  productName: string;
  productCategory?: string;
  productDescription?: string;
  platform: string;
  idea: string;
  scenario: string;
  script: string;
  imagePrompt: string;
  videoPrompt: string;
  selectedTemplateId?: string;
  selectedTemplateName?: string;
  templateCode?: string;
  videoModel?: string;
}

export default function BulkCreate() {
  const location = useLocation();
  const navigate = useNavigate();
  const hasLoadedSettingsRef = useRef(false);
  const [step, setStep] = useState(1);
  const [workflowMode, setWorkflowMode] = useState<'product-first' | 'template-first'>('product-first');

  const [products, setProducts] = useState<Product[]>([]);
  const [templates, setTemplates] = useState<EnrichedTemplate[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);

  // Template-First state: selected templates & map of templateId -> productIds[]
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);
  const [templateProductMap, setTemplateProductMap] = useState<Record<string, string[]>>({});
  const [expandedTemplatePreviewId, setExpandedTemplatePreviewId] = useState<string | null>(null);
  const [templateSearchQuery, setTemplateSearchQuery] = useState('');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<string>('all');

  // Product-First Step 2 template selection control
  const [templateSelectionMode, setTemplateSelectionMode] = useState<'auto' | 'pool' | 'per-post'>('auto');
  const [allowedTemplateIds, setAllowedTemplateIds] = useState<string[]>([]);
  const [perPostTemplateMap, setPerPostTemplateMap] = useState<Record<string, string>>({});

  // Step 3 per-card template re-adaptation loading state
  const [adaptingPromptIndex, setAdaptingPromptIndex] = useState<number | null>(null);

  const [numPosts, setNumPosts] = useState(1);
  const [isSchedulingActive, setIsSchedulingActive] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<"1:1" | "9:16" | "16:9">("9:16");
  const [productionEngine] = useState<'standard' | 'seedance'>('seedance');
  const [videoModel, setVideoModel] = useState<string>(DEFAULT_VIDEO_MODEL);
  const [imageModel, setImageModel] = useState<string>(DEFAULT_IMAGE_MODEL);
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [reviewPrompts, setReviewPrompts] = useState(true);
  const [autoGenerateVideo, setAutoGenerateVideo] = useState(false);
  const [brandGuidelines, setBrandGuidelines] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'ai'; text: string }[]>([
    { role: 'ai', text: 'مرحباً! أنا مساعدك الذكي. يمكنك إخباري بما تريد إنشاؤه، مثلاً: "أريد 5 منشورات لمنتج سيروم فيتامين سي على تيك توك الأسبوع القادم".' }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);

  const [progress, setProgress] = useState({ current: 0, total: 0, status: '' });
  const [generatedPrompts, setGeneratedPrompts] = useState<GeneratedPrompt[]>([]);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);

  const normalizeCategory = (cat?: string, name?: string): string => {
    const c = (cat || '').toLowerCase().trim();
    if (c === 'scrub' || c === 'سنفرة') return 'scrub';
    if (c === 'butter' || c === 'whipped butter' || c === 'الزبدة' || c === 'زبدة') return 'butter';
    if (c === 'shaveoil' || c === 'shave oil' || c === 'زيت الحلاقة' || c === 'زيت حلاقة') return 'shaveOil';
    if (c === 'gelwash' || c === 'gel wash' || c === 'جل الاستحمام' || c === 'جل استحمام') return 'gelWash';
    const n = (name || '').toLowerCase();
    if (n.includes('butter') || n.includes('زبد')) return 'butter';
    if (n.includes('shave') || n.includes('oil') || n.includes('حلاق')) return 'shaveOil';
    if (n.includes('gel') || n.includes('wash') || n.includes('استحمام')) return 'gelWash';
    return 'scrub';
  };

  useEffect(() => {
    const fetchData = async (user: any) => {
      try {
        // Fetch products
        const q = query(collection(db, 'products'));
        const snapshot = await getDocs(q);
        const fetchedProducts = snapshot.docs.map(docSnap => ({ ...docSnap.data(), id: docSnap.id } as Product));
        setProducts(fetchedProducts);

        // Fetch templates
        const tplSnap = await getDocs(query(collection(db, 'seedanceTemplates')));
        const rawTemplates = tplSnap.docs
          .map(docSnap => ({ ...docSnap.data(), id: docSnap.id } as any))
          .filter(t => t.status !== 'draft' && t.active !== false);
        const enriched = rawTemplates.map(t => parseTemplateMetadata(t));
        setTemplates(enriched);

        // Fetch brand settings
        const brandDoc = await getDoc(doc(db, 'brandSettings', user.uid));
        if (brandDoc.exists()) {
          setBrandGuidelines(brandDoc.data().guidelinesText || '');
        }

        // Fetch global AI settings ONLY once on initial mount so auth refreshes never overwrite the user's chosen model
        if (!hasLoadedSettingsRef.current) {
          hasLoadedSettingsRef.current = true;
          let resolvedVideoModel = DEFAULT_VIDEO_MODEL;
          const settingsDoc = await getDoc(doc(db, 'settings', 'ai_models'));
          if (settingsDoc.exists()) {
            const settings = settingsDoc.data();
            if (settings.defaultImageModel) setImageModel(settings.defaultImageModel);
            if (settings.defaultVideoModel) {
              resolvedVideoModel = normalizeVideoModel(settings.defaultVideoModel);
              setVideoModel(resolvedVideoModel);
            }
          }
        }

        // Check if navigated from SuperAdmin with preselected templates
        const navState = location.state as {
          mode?: 'template-first';
          preselectedTemplateIds?: string[];
          videoModel?: string;
        } | null;

        if (navState?.preselectedTemplateIds && navState.preselectedTemplateIds.length > 0) {
          setWorkflowMode('template-first');
          setSelectedTemplateIds(navState.preselectedTemplateIds);
          if (navState.videoModel) {
            setVideoModel(normalizeVideoModel(navState.videoModel));
          } else {
            const firstTpl = enriched.find(t => navState.preselectedTemplateIds!.includes(t.id));
            if (firstTpl) {
              setVideoModel(firstTpl.modelPipeline === 'seedance-2.5' ? 'seedance-2.5' : DEFAULT_VIDEO_MODEL);
            }
          }
          // Auto-pair each preselected template with 1 matching category product so user can immediately proceed or adjust
          const initialMap: Record<string, string[]> = {};
          navState.preselectedTemplateIds.forEach(tplId => {
            const tpl = enriched.find(t => t.id === tplId);
            if (tpl) {
              const matchingProduct = fetchedProducts.find(
                p => normalizeCategory(p.category, p.name) === tpl.category
              ) || fetchedProducts[0];
              if (matchingProduct) {
                initialMap[tplId] = [matchingProduct.id];
              }
            }
          });
          setTemplateProductMap(initialMap);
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
  }, [location.state]);

  // Templates filtered by current videoModel pipeline
  const activePipeline = isSeedanceVideoModel(videoModel) ? 'seedance-2.5' : 'omni-flash';

  const handleVideoModelChange = (nextModel: string) => {
    if(nextModel==='happywan'){setVideoModel(nextModel);return}
    const normalized = normalizeVideoModel(nextModel);
    const nextPipeline = isSeedanceVideoModel(normalized) ? 'seedance-2.5' : 'omni-flash';
    setVideoModel(normalized);

    const compatibleIds = new Set(
      templates.filter(t => t.modelPipeline === nextPipeline).map(t => t.id)
    );
    setSelectedTemplateIds(prev => prev.filter(id => compatibleIds.has(id)));
    setTemplateProductMap(prev => {
      const next: Record<string, string[]> = {};
      Object.entries(prev).forEach(([tplId, prodIds]) => {
        if (compatibleIds.has(tplId)) next[tplId] = prodIds;
      });
      return next;
    });
    setAllowedTemplateIds(prev => prev.filter(id => compatibleIds.has(id)));
    setPerPostTemplateMap(prev => {
      const next: Record<string, string> = {};
      Object.entries(prev).forEach(([slot, tplId]) => {
        if (!tplId || compatibleIds.has(tplId)) next[slot] = tplId;
      });
      return next;
    });
    setGeneratedPrompts([]);
  };

  const modelTemplates = useMemo(() => {
    return templates.filter(t => t.modelPipeline === activePipeline);
  }, [templates, activePipeline]);

  const filteredTemplatesForExplorer = useMemo(() => {
    return modelTemplates.filter(t => {
      if (templateCategoryFilter !== 'all' && t.category !== templateCategoryFilter) return false;
      if (templateSearchQuery.trim()) {
        const q = templateSearchQuery.toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.templateCode.toLowerCase().includes(q) ||
          t.instruction.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [modelTemplates, templateCategoryFilter, templateSearchQuery]);

  // Compute concrete (Template, Product) pairs when in template-first mode (strictly matching activePipeline)
  const computedTemplateFirstPairs = useMemo<TemplateProductPair[]>(() => {
    const pairs: TemplateProductPair[] = [];
    selectedTemplateIds.forEach(tplId => {
      const tpl = templates.find(t => t.id === tplId && t.modelPipeline === activePipeline);
      if (!tpl) return;
      const prodIds = templateProductMap[tplId] || [];
      prodIds.forEach(prodId => {
        const prod = products.find(p => p.id === prodId);
        if (prod) {
          pairs.push({
            templateId: tpl.id,
            templateName: tpl.name,
            templateCode: tpl.templateCode,
            product: prod
          });
        }
      });
    });
    return pairs;
  }, [selectedTemplateIds, templateProductMap, templates, products, activePipeline]);

  const toggleTemplateSelection = (tpl: EnrichedTemplate) => {
    setSelectedTemplateIds(prev => {
      const exists = prev.includes(tpl.id);
      if (exists) {
        return prev.filter(id => id !== tpl.id);
      } else {
        // Auto-assign 1 compatible product if none assigned yet
        if (!templateProductMap[tpl.id] || templateProductMap[tpl.id].length === 0) {
          const matchingProd = products.find(p => normalizeCategory(p.category, p.name) === tpl.category) || products[0];
          if (matchingProd) {
            setTemplateProductMap(m => ({ ...m, [tpl.id]: [matchingProd.id] }));
          }
        }
        return [...prev, tpl.id];
      }
    });
  };

  const toggleProductForTemplate = (templateId: string, productId: string) => {
    setTemplateProductMap(prev => {
      const current = prev[templateId] || [];
      const updated = current.includes(productId)
        ? current.filter(id => id !== productId)
        : [...current, productId];
      return { ...prev, [templateId]: updated };
    });
  };

  const autoAssignMatchingProductsForTemplate = (tpl: EnrichedTemplate, count = 2) => {
    const matching = products.filter(p => normalizeCategory(p.category, p.name) === tpl.category);
    const chosen = (matching.length > 0 ? matching : products).slice(0, count).map(p => p.id);
    setTemplateProductMap(prev => ({ ...prev, [tpl.id]: chosen }));
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const userMsg = chatInput;
    setChatMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      const headers={'Content-Type':'application/json'};

      const response = await apiFetch('/api/chat', {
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

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const csvText = event.target?.result as string;
        const lines = csvText.split('\n');
        const newProducts = [];
        const startIndex = lines[0].toLowerCase().includes('name') ? 1 : 0;

        for (let i = startIndex; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;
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
        }
      } catch (error) {
        console.error("Error parsing CSV:", error);
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleProduct = (id: string) => {
    setSelectedProducts(prev =>
      prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]
    );
  };

  const canProceedFromStep1 = workflowMode === 'product-first'
    ? selectedProducts.length > 0
    : computedTemplateFirstPairs.length > 0;

  const handleGeneratePrompts = async () => {
    if (!auth.currentUser) return;
    if (workflowMode === 'product-first' && selectedProducts.length === 0) return;
    if (workflowMode === 'template-first' && computedTemplateFirstPairs.length === 0) return;

    setQuotaError(null);
    setIsGenerating(true);
    setStep(3);

    // Build explicit template-product pairs if in template-first mode or per-post mode
    let pairsToRun: TemplateProductPair[] | undefined = undefined;
    let selectedProdsData = products.filter(p => selectedProducts.includes(p.id));

    if (workflowMode === 'template-first') {
      pairsToRun = computedTemplateFirstPairs;
      const uniqueProdIds = Array.from(new Set(pairsToRun.map(p => p.product.id)));
      selectedProdsData = products.filter(p => uniqueProdIds.includes(p.id));
    } else if (templateSelectionMode === 'per-post') {
      const customPairs: TemplateProductPair[] = [];
      selectedProdsData.forEach(prod => {
        for (let i = 0; i < numPosts; i++) {
          const slotKey = `${prod.id}-${i}`;
          const chosenTplId = perPostTemplateMap[slotKey];
          const chosenTpl = templates.find(t => t.id === chosenTplId);
          customPairs.push({
            templateId: chosenTpl?.id || '',
            templateName: chosenTpl?.name || 'اختيار ذكي تلقائي',
            templateCode: chosenTpl?.templateCode || '',
            product: prod
          });
        }
      });
      pairsToRun = customPairs;
    }

    const normalizedVideoModel = normalizeVideoModel(videoModel);
    const totalExpected = pairsToRun ? pairsToRun.length : selectedProdsData.length * numPosts;
    setProgress({ current: 0, total: totalExpected, status: 'تهيئة الحملة وتوليد الأفكار...' });

    try {
      const campRef = await addDoc(collection(db, 'campaigns'), {
        name: workflowMode === 'template-first'
          ? `حملة قوالب موجهة (${computedTemplateFirstPairs.length}) - ${new Date().toLocaleDateString('ar-SA')}`
          : `حملة ${new Date().toLocaleDateString('ar-SA')}`,
        productIds: selectedProdsData.map(p => p.id),
        platforms: [aspectRatio],
        videoModel: normalizedVideoModel,
        imageModel,
        reviewPrompts,
        startDate: isSchedulingActive ? (dateRange.start || new Date().toISOString()) : '',
        endDate: isSchedulingActive ? (dateRange.end || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()) : '',
        numberOfPosts: totalExpected,
        status: reviewPrompts ? 'reviewing_prompts' : 'generating',
        createdAt: new Date().toISOString(),
        authorId: auth.currentUser.uid
      });

      const campId = campRef.id;
      setCampaignId(campId);

      const context: OrchestrationContext = {
        campaignId: campId,
        products: selectedProdsData,
        platforms: [aspectRatio],
        numPosts,
        aspectRatio,
        engine: productionEngine,
        imageModel,
        videoModel: normalizedVideoModel,
        additionalInstructions,
        brandGuidelines,
        reviewPrompts,
        autoGenerateVideo,
        templateSelectionMode: workflowMode === 'template-first' ? 'template-first' : templateSelectionMode,
        allowedTemplateIds: templateSelectionMode === 'pool' && allowedTemplateIds.length > 0 ? allowedTemplateIds : undefined,
        templateProductPairs: pairsToRun,
        startDate: isSchedulingActive ? (dateRange.start || new Date().toISOString()) : undefined,
        endDate: isSchedulingActive ? (dateRange.end || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()) : undefined,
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
      setQuotaError(error?.message || "تعذر توليد أفكار الحملة. يرجى المحاولة مرة أخرى.");
      setIsGenerating(false);
      setStep(2);
    }
  };

  const handleGenerateMedia = async (promptsToGenerate: GeneratedPrompt[] = generatedPrompts, campId: string = campaignId!) => {
    if (!auth.currentUser || !campId || promptsToGenerate.length === 0) return;

    setQuotaError(null);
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
        videoModel: normalizeVideoModel(videoModel),
        brandGuidelines,
        reviewPrompts,
        autoGenerateVideo,
        onProgress: setProgress
      };

      await resumeOrchestrator(promptsToGenerate, context);
      setStep(4);
    } catch (error: any) {
      console.error("Media generation failed:", error);
      setQuotaError(error?.message || "تعذر إكمال توليد الوسائط.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePromptEdit = (index: number, field: keyof GeneratedPrompt, value: string) => {
    const newPrompts = [...generatedPrompts];
    newPrompts[index] = { ...newPrompts[index], [field]: value };
    setGeneratedPrompts(newPrompts);
  };

  const handleSwitchPromptTemplate = async (index: number, newTemplateId: string) => {
    const currentPrompt = generatedPrompts[index];
    if (!currentPrompt || !newTemplateId) return;
    const product = products.find(p => p.id === currentPrompt.productId);
    if (!product) return;

    setAdaptingPromptIndex(index);
    try {
      const adapted = await generateSeedancePrompts(
        product.name,
        product.description,
        3,
        additionalInstructions,
        product.category,
        [],
        videoModel,
        newTemplateId
      );
      const updated = [...generatedPrompts];
      updated[index] = {
        ...currentPrompt,
        ...adapted,
        selectedTemplateId: adapted.selectedTemplateId || newTemplateId,
        selectedTemplateName: adapted.selectedTemplateName || currentPrompt.selectedTemplateName,
        templateCode: adapted.templateCode || currentPrompt.templateCode
      };
      setGeneratedPrompts(updated);
    } catch (e) {
      console.error("Failed to switch template for prompt:", e);
    } finally {
      setAdaptingPromptIndex(null);
    }
  };

  const categoryLabel = (cat?: string) => {
    const norm = normalizeCategory(cat);
    if (norm === 'scrub') return 'مقشر (Scrub)';
    if (norm === 'butter') return 'زبدة الجسم (Butter)';
    if (norm === 'shaveOil') return 'زيت حلاقة (Shave Oil)';
    if (norm === 'gelWash') return 'جل استحمام (Gel Wash)';
    return cat || 'عام';
  };

  if(videoModel==='happywan')return <Planner signed startProduct={workflowMode==='product-first'} back={()=>setVideoModel(DEFAULT_VIDEO_MODEL)}/>
  return (
    <div className="max-w-7xl mx-auto flex gap-6 relative" dir="rtl">
      <div className={`flex-1 transition-all duration-300 ${isChatOpen ? 'ml-80' : ''} space-y-8`}>
        <div className="flex flex-wrap justify-between items-end gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">الإنتاج بالجملة واختبار القوالب</h1>
            <p className="text-slate-500 mt-2">قم بتوليد حملات إعلانية متكاملة إما باختيار المنتجات أولاً أو باختيار القوالب وتطبيقها على منتجاتك</p>
          </div>

          <button
            onClick={() => setIsChatOpen(!isChatOpen)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors cursor-pointer ${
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
            { num: 1, label: workflowMode === 'template-first' ? 'القوالب والمنتجات' : 'المنتجات', icon: workflowMode === 'template-first' ? Layers : Package },
            { num: 2, label: 'الإعدادات والتحكم', icon: Settings2 },
            { num: 3, label: 'مراجعة المطالبات', icon: Eye },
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

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 pb-28 min-h-[400px] relative flex flex-col justify-between overflow-hidden">
          {quotaError && (
            <div className="mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center gap-3">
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
                className="space-y-6 pb-8"
              >
                {/* Workflow Mode Switcher */}
                <div className="bg-slate-100 p-1.5 rounded-2xl grid grid-cols-1 sm:grid-cols-2 gap-2 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setWorkflowMode('product-first')}
                    className={`flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl font-bold text-sm transition-all cursor-pointer ${
                      workflowMode === 'product-first'
                        ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Package size={18} className={workflowMode === 'product-first' ? 'text-emerald-600' : 'text-slate-400'} />
                    <div className="text-right">
                      <div>مسار المنتجات أولاً (Product-First)</div>
                      <div className="text-[11px] font-normal text-slate-500">اختر المنتجات ثم حدد طريقة توزيع القوالب</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWorkflowMode('template-first')}
                    className={`flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl font-bold text-sm transition-all cursor-pointer ${
                      workflowMode === 'template-first'
                        ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers size={18} className={workflowMode === 'template-first' ? 'text-emerald-600' : 'text-slate-400'} />
                    <div className="text-right">
                      <div>مسار القوالب أولاً (Template-First)</div>
                      <div className="text-[11px] font-normal text-slate-500">اختر قالب أو أكثر وطبّقها على منتجات محددة للإنتاج أو الاختبار</div>
                    </div>
                  </button>
                </div>

                {workflowMode === 'product-first' ? (
                  <>
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
                      <div>
                        <h2 className="text-lg font-bold text-slate-800">اختر المنتجات المراد التسويق لها</h2>
                        <p className="text-xs text-slate-500 mt-1">تم تحديد {selectedProducts.length} منتج من أصل {products.length}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="file"
                          accept=".csv"
                          ref={fileInputRef}
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                        <button
                          onClick={() => fileInputRef.current?.click()}
                          className="flex items-center gap-2 text-success bg-white border border-success/30 px-4 py-2 rounded-xl font-semibold hover:bg-success/5 transition-colors text-sm cursor-pointer"
                        >
                          <Upload size={16} />
                          <span>رفع منتجات (CSV)</span>
                        </button>
                        <button
                          onClick={() => setStep(2)}
                          disabled={!canProceedFromStep1}
                          className="flex items-center gap-2 bg-success hover:opacity-95 disabled:bg-slate-200 disabled:text-slate-400 text-white px-6 py-2 rounded-xl font-semibold transition-all shadow-md text-sm cursor-pointer"
                        >
                          <span>التالي</span>
                          <ChevronLeft size={16} />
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
                          {product.category && (
                            <span className="inline-block mt-1 px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-medium rounded">
                              {categoryLabel(product.category)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  /* TEMPLATE-FIRST WORKFLOW */
                  <div className="space-y-6">
                    {/* Header & Model Pipeline Selector */}
                    <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                      <div>
                        <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                          <Layers size={20} className="text-emerald-600" />
                          <span>اختر القوالب الإبداعية وربطها بالمنتجات</span>
                        </h2>
                        <p className="text-xs text-slate-500 mt-1">
                          محدد حالياً: <span className="font-bold text-emerald-700">{selectedTemplateIds.length} قالب</span> · إجمالي عمليات التوليد المجدولة: <span className="font-bold text-slate-900">{computedTemplateFirstPairs.length} منشور</span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs">
                          <span className="text-slate-500 font-medium">محرك الفيديو:</span>
                          <select
                            value={videoModel}
                            onChange={(e) => handleVideoModelChange(e.target.value)}
                            className="font-bold text-slate-800 outline-none bg-transparent cursor-pointer"
                          >
                            {[...VIDEO_MODELS,{id:'happywan',name:'HappyWan · TH6'}].map(m => (
                              <option key={m.id} value={m.id}>{m.name}</option>
                            ))}
                          </select>
                        </div>

                        <button
                          onClick={() => setStep(2)}
                          disabled={!canProceedFromStep1}
                          className="flex items-center gap-2 bg-success hover:opacity-95 disabled:bg-slate-200 disabled:text-slate-400 text-white px-6 py-2 rounded-xl font-semibold transition-all shadow-md text-sm cursor-pointer mr-auto"
                        >
                          <span>التالي ({computedTemplateFirstPairs.length})</span>
                          <ChevronLeft size={16} />
                        </button>
                      </div>
                    </div>

                    {/* Search & Category Filter */}
                    <div className="flex flex-col sm:flex-row gap-3">
                      <div className="relative flex-1">
                        <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={templateSearchQuery}
                          onChange={(e) => setTemplateSearchQuery(e.target.value)}
                          placeholder="ابحث برمز القالب (مثل SD25-07) أو اسم القالب أو الكلمات المفتاحية..."
                          className="w-full pr-10 pl-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                        {[
                          { id: 'all', label: 'الكل' },
                          { id: 'scrub', label: 'مقشر (Scrub)' },
                          { id: 'butter', label: 'زبدة (Butter)' },
                          { id: 'gelWash', label: 'جل (Gel Wash)' },
                          { id: 'shaveOil', label: 'زيت (Shave Oil)' }
                        ].map(cat => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setTemplateCategoryFilter(cat.id)}
                            className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                              templateCategoryFilter === cat.id
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Template Selection Cards with Inline Product Pairing */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[540px] overflow-y-auto pr-1">
                      {filteredTemplatesForExplorer.map(tpl => {
                        const isSelected = selectedTemplateIds.includes(tpl.id);
                        const pairedProductIds = templateProductMap[tpl.id] || [];
                        const isPreviewOpen = expandedTemplatePreviewId === tpl.id;
                        const categoryProducts = products.filter(p => normalizeCategory(p.category, p.name) === tpl.category);

                        return (
                          <div
                            key={tpl.id}
                            className={`rounded-2xl border-2 p-4 transition-all flex flex-col justify-between ${
                              isSelected
                                ? 'border-emerald-500 bg-emerald-50/40 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div>
                              {/* Card Top Row */}
                              <div className="flex items-start justify-between gap-2 mb-2">
                                <div
                                  onClick={() => toggleTemplateSelection(tpl)}
                                  className="flex items-start gap-2.5 cursor-pointer flex-1"
                                >
                                  <div className={`w-5 h-5 mt-0.5 rounded-md border flex items-center justify-center shrink-0 ${
                                    isSelected ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'
                                  }`}>
                                    {isSelected && <CheckCircle2 size={14} />}
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                                        {tpl.templateCode}
                                      </span>
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                        {categoryLabel(tpl.category)}
                                      </span>
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 flex items-center gap-1">
                                        <Clock size={11} />
                                        {tpl.targetDurationSec}s
                                      </span>
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600 flex items-center gap-1">
                                        <Film size={11} />
                                        {tpl.shotCount} لقطات
                                      </span>
                                      {(tpl.usageCount > 0 || tpl.imageAvgRating || tpl.videoAvgRating) && (
                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
                                          <Star size={10} className="fill-amber-400 text-amber-400" />
                                          {tpl.usageCount} استخدام
                                        </span>
                                      )}
                                    </div>
                                    <h3 className="font-bold text-slate-900 text-sm mt-1.5">{tpl.name}</h3>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setExpandedTemplatePreviewId(isPreviewOpen ? null : tpl.id)}
                                  className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center gap-1 shrink-0 cursor-pointer"
                                >
                                  <span>معاينة</span>
                                  {isPreviewOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                </button>
                              </div>

                              {/* Expandable Prompt Preview */}
                              {isPreviewOpen && (
                                <div className="mt-3 p-3 rounded-xl bg-slate-900 text-slate-100 text-xs space-y-2" dir="ltr">
                                  <div>
                                    <span className="text-emerald-400 font-bold block mb-0.5">IMAGE PROMPT (T=0):</span>
                                    <p className="text-slate-300 line-clamp-3 font-mono text-[11px]">{tpl.parsedImagePrompt}</p>
                                  </div>
                                  <div className="border-t border-slate-700 pt-2">
                                    <span className="text-amber-400 font-bold block mb-0.5">VIDEO PROMPT ({tpl.targetDurationSec}s):</span>
                                    <p className="text-slate-300 line-clamp-4 font-mono text-[11px] whitespace-pre-line">{tpl.parsedVideoPrompt}</p>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Product Pairing Drawer when Template is Selected */}
                            {isSelected && (
                              <div className="mt-4 pt-3 border-t border-emerald-200/80 space-y-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-emerald-900">
                                    المنتجات المربوطة بهذا القالب ({pairedProductIds.length}):
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => autoAssignMatchingProductsForTemplate(tpl, 2)}
                                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 bg-white border border-emerald-300 px-2.5 py-1 rounded-lg cursor-pointer"
                                  >
                                    تعيين منتجين مطابقين تلقائياً
                                  </button>
                                </div>

                                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1">
                                  {(categoryProducts.length > 0 ? categoryProducts : products).map(prod => {
                                    const active = pairedProductIds.includes(prod.id);
                                    return (
                                      <button
                                        key={prod.id}
                                        type="button"
                                        onClick={() => toggleProductForTemplate(tpl.id, prod.id)}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                                          active
                                            ? 'bg-emerald-600 text-white shadow-xs'
                                            : 'bg-white border border-slate-200 text-slate-700 hover:border-emerald-400'
                                        }`}
                                      >
                                        <span>{prod.name}</span>
                                        {active && <CheckCircle2 size={12} />}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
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
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100 mb-6">
                  <div>
                    <h2 className="text-lg font-bold text-slate-800">إعدادات النشر والتحكم بالقوالب</h2>
                    <p className="text-xs text-slate-500 mt-1">حدد تفاصيل الإطلاق وتخصيصات القوالب للحملة</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setStep(1)}
                      className="flex items-center gap-2 text-text-light hover:bg-slate-200 bg-white border border-slate-200 px-4 py-2 rounded-xl font-medium transition-colors text-sm cursor-pointer"
                    >
                      <ChevronRight size={16} />
                      <span>السابق</span>
                    </button>
                    <button
                      onClick={handleGeneratePrompts}
                      className="flex items-center gap-2 bg-success hover:opacity-95 text-white px-6 py-2 rounded-xl font-bold transition-all shadow-md text-sm cursor-pointer"
                    >
                      <Wand2 size={16} />
                      <span>{reviewPrompts ? 'توليد الأفكار للمراجعة' : 'بدء التوليد الكامل'}</span>
                    </button>
                  </div>
                </div>

                {/* Template Control Section */}
                {workflowMode === 'product-first' ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                          <Layers size={18} className="text-emerald-600" />
                          <span>طريقة اختيار وتوزيع القوالب (Template Control)</span>
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          اختر كيف يقوم المخرج الذكي بتعيين القوالب للمنشورات المطلوبة ({modelTemplates.length} قالب متاح لمحرك {videoModel === 'seedance-2.5' ? 'Seedance 2.5' : 'Gemini Omni Flash 1.2'})
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[
                        {
                          id: 'auto',
                          title: 'اختيار ذكي تلقائي (Auto AI)',
                          desc: 'يختار الذكاء الاصطناعي أفضل قالب لكل منتج مع التدوير التلقائي لمنع التكرار'
                        },
                        {
                          id: 'pool',
                          title: 'مجموعة قوالب محددة (Pool)',
                          desc: 'حدد مجموعة قوالب مفضلة ليقتصر التوليد والتدوير عليها فقط'
                        },
                        {
                          id: 'per-post',
                          title: 'تعيين قالب لكل منشور (Per-Post)',
                          desc: 'اختر القالب المحدد يدوياً لكل منتج ولكل منشور على حدة'
                        }
                      ].map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTemplateSelectionMode(opt.id as any)}
                          className={`text-right p-3.5 rounded-xl border-2 transition-all cursor-pointer ${
                            templateSelectionMode === opt.id
                              ? 'border-emerald-600 bg-white shadow-xs'
                              : 'border-slate-200 bg-slate-100/70 hover:bg-white'
                          }`}
                        >
                          <div className="font-bold text-sm text-slate-900 flex items-center justify-between">
                            <span>{opt.title}</span>
                            {templateSelectionMode === opt.id && <CheckCircle2 size={16} className="text-emerald-600" />}
                          </div>
                          <p className="text-xs text-slate-500 mt-1">{opt.desc}</p>
                        </button>
                      ))}
                    </div>

                    {templateSelectionMode === 'pool' && (
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-700">
                            اختر القوالب المسموح بها في هذه الحملة ({allowedTemplateIds.length} محدد):
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAllowedTemplateIds(
                                allowedTemplateIds.length === modelTemplates.length ? [] : modelTemplates.map(t => t.id)
                              )
                            }
                            className="text-xs text-emerald-600 font-semibold hover:underline cursor-pointer"
                          >
                            {allowedTemplateIds.length === modelTemplates.length ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                          {modelTemplates.map(tpl => {
                            const checked = allowedTemplateIds.includes(tpl.id);
                            return (
                              <div
                                key={tpl.id}
                                onClick={() =>
                                  setAllowedTemplateIds(prev =>
                                    prev.includes(tpl.id) ? prev.filter(id => id !== tpl.id) : [...prev, tpl.id]
                                  )
                                }
                                className={`p-2.5 rounded-lg border text-xs cursor-pointer flex items-center justify-between gap-2 ${
                                  checked ? 'border-emerald-500 bg-emerald-50 font-bold text-emerald-950' : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <div className="truncate">
                                  <span className="font-mono text-[10px] bg-slate-800 text-white px-1.5 py-0.5 rounded ml-1.5">
                                    {tpl.templateCode}
                                  </span>
                                  <span>{tpl.name}</span>
                                </div>
                                {checked && <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {templateSelectionMode === 'per-post' && (
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 max-h-64 overflow-y-auto">
                        <span className="text-xs font-bold text-slate-700 block">
                          تخصيص القالب لكل منشور ({selectedProducts.length * numPosts} منشور):
                        </span>
                        {products
                          .filter(p => selectedProducts.includes(p.id))
                          .map(prod => {
                            const prodCat = normalizeCategory(prod.category, prod.name);
                            const compatible = modelTemplates.filter(t => t.category === prodCat);
                            const listToUse = compatible.length > 0 ? compatible : modelTemplates;

                            return Array.from({ length: numPosts }).map((_, postIdx) => {
                              const slotKey = `${prod.id}-${postIdx}`;
                              return (
                                <div key={slotKey} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100 last:border-none">
                                  <div className="text-xs font-bold text-slate-800">
                                    {prod.name} <span className="text-slate-400 font-normal">— منشور #{postIdx + 1}</span>
                                  </div>
                                  <select
                                    value={perPostTemplateMap[slotKey] || ''}
                                    onChange={(e) => setPerPostTemplateMap(prev => ({ ...prev, [slotKey]: e.target.value }))}
                                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:ring-1 focus:ring-emerald-500"
                                  >
                                    <option value="">اختيار ذكي تلقائي (Auto AI)</option>
                                    {listToUse.map(tpl => (
                                      <option key={tpl.id} value={tpl.id}>
                                        [{tpl.templateCode}] {tpl.name} ({tpl.targetDurationSec}s)
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            });
                          })}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Summary Banner in Step 2 for Template-First Mode */
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-emerald-950 text-sm flex items-center gap-2">
                        <Sparkles size={16} className="text-emerald-600" />
                        <span>مسار القوالب أولاً نشط ({computedTemplateFirstPairs.length} زوج قالب × منتج جاهز للتوليد)</span>
                      </h3>
                      <p className="text-xs text-emerald-800 mt-1">
                        سيتم توليد منشور مخصص لكل زوج (قالب + منتج) اخترته في الخطوة السابقة مع الحفاظ على بنية القالب المختار.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="text-xs font-bold text-emerald-700 bg-white border border-emerald-300 px-3 py-1.5 rounded-lg hover:bg-emerald-100 cursor-pointer shrink-0"
                    >
                      تعديل القوالب أو المنتجات
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-6">
                    {workflowMode === 'product-first' && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-2">عدد المنشورات لكل منتج</label>
                        <input
                          type="number"
                          min="1"
                          max="30"
                          value={numPosts}
                          onChange={(e) => setNumPosts(parseInt(e.target.value) || 1)}
                          className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-lg font-medium"
                        />
                      </div>
                    )}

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
                          onChange={(e) => handleVideoModelChange(e.target.value)}
                          className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                        >
                          {[...VIDEO_MODELS,{id:'happywan',name:'HappyWan · TH6'}].map(m => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                        <p className="text-xs text-emerald-700 font-medium mt-1.5">
                          {isSeedanceVideoModel(videoModel)
                            ? 'سيتم التوجيه حصراً إلى محرك Seedance 2.5 (Fal.ai) وقوالب SD25 المخصصة (12–28 ثانية)'
                            : 'سيتم التوجيه حصراً إلى محرك Gemini Omni Flash 1.2 وقوالبه المخصصة (حتى 15 ثانية)'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <label className="block text-sm font-medium text-slate-700">تعليمات إضافية للمُخرج (AI Instructions)</label>
                      <textarea
                        placeholder="مثال: ركز على ملمس الحبيبات والإضاءة الدافئة..."
                        value={additionalInstructions}
                        onChange={(e) => setAdditionalInstructions(e.target.value)}
                        className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px] text-sm"
                      />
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
                          <span className="block font-medium text-slate-800">مراجعة المطالبات قبل التوليد (خطوة 3)</span>
                          <span className="text-xs text-slate-500">يتيح لك مراجعة النصوص أو استبدال القالب لأي منشور قبل توليد الصور والفيديو</span>
                        </div>
                      </label>
                      <div className="border-t border-slate-200 pt-3">
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoGenerateVideo}
                            onChange={(e) => setAutoGenerateVideo(e.target.checked)}
                            className="w-5 h-5 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                          />
                          <div>
                            <span className="block font-medium text-slate-800">توليد الفيديو تلقائياً بعد الصورة الافتتاحية</span>
                            <span className="text-xs text-slate-500">عند التفعيل سيتم توليد الفيديو مباشرة بعد توليد الصورة، أو اتركه غير مفعل لمراجعة الصورة أولاً في المكتبة ثم توليد الفيديو</span>
                          </div>
                        </label>
                      </div>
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
                                onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
                                className="w-full px-3 py-2 border border-slate-200 rounded-lg outline-none text-sm bg-white"
                                disabled={!isSchedulingActive}
                              />
                            </div>
                            <div>
                              <label className={`block text-xs font-medium ${isSchedulingActive ? 'text-emerald-700' : 'text-slate-500'} mb-1`}>إلى تاريخ</label>
                              <input
                                type="date"
                                value={dateRange.end}
                                onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
                                className="w-full px-3 py-2 border border-slate-200 rounded-lg outline-none text-sm bg-white"
                                disabled={!isSchedulingActive}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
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
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100 mb-6">
                  <div>
                    <h2 className="text-lg font-bold text-slate-800">مراجعة الأفكار والمطالبات وتخصيص القوالب</h2>
                    <p className="text-xs text-slate-500 mt-1">يمكنك تعديل النصوص أو تبديل القالب لأي بطاقة وإعادة تكييف المطالبة فوراً ({generatedPrompts.length} منشورات)</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setStep(2)}
                      className="flex items-center gap-2 text-text-light hover:bg-slate-200 bg-white border border-slate-200 px-4 py-2 rounded-xl font-medium transition-colors text-sm cursor-pointer"
                    >
                      <ChevronRight size={16} />
                      <span>السابق</span>
                    </button>
                    <button
                      onClick={() => campaignId && handleGenerateMedia(generatedPrompts, campaignId)}
                      className="flex items-center gap-2 bg-success hover:opacity-95 text-white px-6 py-2 rounded-xl font-bold transition-all shadow-md text-sm cursor-pointer"
                    >
                      <Wand2 size={16} />
                      <span>اعتماد وتوليد الوسائط</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-6 max-h-[60vh] overflow-y-auto pr-2">
                  {generatedPrompts.map((prompt, index) => {
                    const prodCat = normalizeCategory(prompt.productCategory, prompt.productName);
                    const compatibleTemplates = modelTemplates.filter(t => t.category === prodCat);
                    const switcherTemplates = compatibleTemplates.length > 0 ? compatibleTemplates : modelTemplates;
                    const isAdapting = adaptingPromptIndex === index;

                    return (
                      <div key={prompt.id} className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-3">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <h3 className="font-bold text-slate-900">{prompt.productName}</h3>
                            <span className="text-xs font-medium bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md">
                              {prompt.platform}
                            </span>
                            {prompt.selectedTemplateName && (
                              <span className="text-xs font-bold bg-emerald-100 text-emerald-900 px-2.5 py-1 rounded-lg flex items-center gap-1.5 border border-emerald-200">
                                <Layers size={13} className="text-emerald-700" />
                                {prompt.templateCode && <span className="font-mono text-[11px] bg-emerald-800 text-white px-1.5 py-0.2 rounded">{prompt.templateCode}</span>}
                                <span>{prompt.selectedTemplateName}</span>
                              </span>
                            )}
                          </div>

                          {/* Per-Card Template Switcher & Re-Adapt */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1">
                              <span className="text-[11px] text-slate-500 font-medium">تغيير القالب:</span>
                              <select
                                disabled={isAdapting}
                                value={prompt.selectedTemplateId || ''}
                                onChange={(e) => handleSwitchPromptTemplate(index, e.target.value)}
                                className="text-xs font-bold text-slate-800 bg-transparent outline-none max-w-[210px] cursor-pointer"
                              >
                                <option value="" disabled>اختر قالباً بديلاً...</option>
                                {switcherTemplates.map(tpl => (
                                  <option key={tpl.id} value={tpl.id}>
                                    [{tpl.templateCode}] {tpl.name} ({tpl.targetDurationSec}s)
                                  </option>
                                ))}
                              </select>
                            </div>

                            <button
                              type="button"
                              disabled={isAdapting}
                              onClick={() =>
                                prompt.selectedTemplateId
                                  ? handleSwitchPromptTemplate(index, prompt.selectedTemplateId)
                                  : handleSwitchPromptTemplate(index, switcherTemplates[0]?.id || '')
                              }
                              className="text-xs text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isAdapting ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                              <span>إعادة تكييف القالب</span>
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-500 mb-1">الفكرة / القالب</label>
                          <input
                            type="text"
                            value={prompt.idea}
                            onChange={(e) => handlePromptEdit(index, 'idea', e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none bg-white"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-500 mb-1">وصف الصورة الافتتاحية (Image Prompt — T=0)</label>
                          <textarea
                            value={prompt.imagePrompt}
                            onChange={(e) => handlePromptEdit(index, 'imagePrompt', e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none min-h-[80px] bg-white font-mono text-xs"
                            dir="ltr"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-500 mb-1">وصف تحريك الفيديو (Video Prompt)</label>
                          <textarea
                            value={prompt.videoPrompt || ''}
                            onChange={(e) => handlePromptEdit(index, 'videoPrompt', e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-1 focus:ring-emerald-500 outline-none min-h-[110px] bg-white font-mono text-xs"
                            dir="ltr"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {step === 4 && (
              <motion.div
                key="step4"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center justify-center py-12 text-center"
              >
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100 mb-8 w-full max-w-2xl text-right">
                  <div>
                    <h2 className="text-lg font-bold text-slate-800">تم التوليد والجدولة بنجاح!</h2>
                    <p className="text-xs text-slate-500 mt-1">اكتملت جميع العمليات الإبداعية بنجاح وتم تسجيل إحصائيات استخدام القوالب</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => navigate('/library')}
                      className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold transition-colors text-sm cursor-pointer"
                    >
                      <span>مكتبة المحتوى والتقييم</span>
                    </button>
                    <button
                      onClick={() => navigate('/calendar')}
                      className="flex items-center gap-2 bg-text-dark hover:opacity-90 text-white px-5 py-2.5 rounded-xl font-bold transition-colors text-sm cursor-pointer"
                    >
                      <span>التقويم</span>
                      <ChevronLeft size={16} />
                    </button>
                  </div>
                </div>
                <div className="w-24 h-24 bg-success-light text-success rounded-full flex items-center justify-center mb-6">
                  <CheckCircle2 size={48} />
                </div>
                <h2 className="text-3xl font-extrabold text-slate-800 mb-4">تم التوليد والجدولة بنجاح!</h2>
                <p className="text-slate-500 mb-4 max-w-md text-sm">
                  تم إنشاء جميع المنشورات وربطها بالقوالب المختارة. يمكنك الآن تقييم جودة الصور والفيديوهات في مكتبة المحتوى.
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          {isGenerating && (
            <div className="flex flex-col items-center justify-center py-8">
              <Loader2 size={40} className="text-success animate-spin mb-4" />
              <p className="text-success font-medium">{progress.status}</p>
              <div className="w-full max-w-md bg-slate-100 rounded-full h-3 mt-4 overflow-hidden">
                <div
                  className="bg-success h-full transition-all duration-500 ease-out"
                  style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 0}%` }}
                ></div>
              </div>
            </div>
          )}

          {/* Unified Fixed Action & Navigation Bar */}
          {!isGenerating && (
            <div className={`fixed bottom-0 right-0 ${isChatOpen ? 'left-0 md:left-80' : 'left-0'} md:right-64 bg-white/95 backdrop-blur-md border-t border-slate-200 py-4 px-8 flex justify-between items-center z-40 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] transition-all duration-300`}>
              <div>
                {step === 1 && workflowMode === 'product-first' && (
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-2 text-success bg-success-light px-4 py-2.5 rounded-xl font-semibold hover:bg-success/10 transition-colors cursor-pointer"
                  >
                    <Upload size={18} />
                    <span>رفع منتجات بالجملة (CSV)</span>
                  </button>
                )}
                {step === 2 && (
                  <button
                    onClick={() => setStep(1)}
                    className="flex items-center gap-2 text-text-light hover:bg-slate-100 px-6 py-2.5 rounded-xl font-medium transition-colors cursor-pointer"
                  >
                    <ChevronRight size={20} />
                    <span>السابق</span>
                  </button>
                )}
                {step === 3 && (
                  <button
                    onClick={() => setStep(2)}
                    className="flex items-center gap-2 text-text-light hover:bg-slate-100 px-6 py-2.5 rounded-xl font-medium transition-colors cursor-pointer"
                  >
                    <ChevronRight size={20} />
                    <span>السابق</span>
                  </button>
                )}
              </div>

              <div>
                {step === 1 && (
                  <button
                    onClick={() => setStep(2)}
                    disabled={!canProceedFromStep1}
                    className="flex items-center gap-2 bg-success hover:opacity-95 disabled:bg-slate-200 disabled:text-slate-400 text-white px-8 py-2.5 rounded-xl font-semibold transition-all shadow-md hover:shadow-lg shadow-success/20 cursor-pointer"
                  >
                    <span>التالي</span>
                    <ChevronLeft size={20} />
                  </button>
                )}
                {step === 2 && (
                  <button
                    onClick={handleGeneratePrompts}
                    className="flex items-center gap-2 bg-success hover:opacity-95 text-white px-8 py-3 rounded-xl font-bold transition-all shadow-md hover:shadow-lg shadow-success/20 cursor-pointer"
                  >
                    <Wand2 size={20} />
                    <span>{reviewPrompts ? 'توليد الأفكار للمراجعة' : 'بدء التوليد الكامل'}</span>
                  </button>
                )}
                {step === 3 && (
                  <button
                    onClick={() => campaignId && handleGenerateMedia(generatedPrompts, campaignId)}
                    className="flex items-center gap-2 bg-success hover:opacity-95 text-white px-8 py-3 rounded-xl font-bold transition-all shadow-md hover:shadow-lg shadow-success/20 cursor-pointer"
                  >
                    <Wand2 size={20} />
                    <span>اعتماد وتوليد الوسائط</span>
                  </button>
                )}
                {step === 4 && (
                  <button
                    onClick={() => navigate('/library')}
                    className="flex items-center gap-2 bg-text-dark hover:opacity-90 text-white px-8 py-3 rounded-xl font-bold transition-colors cursor-pointer"
                  >
                    <span>الذهاب إلى مكتبة المحتوى</span>
                    <ChevronLeft size={20} />
                  </button>
                )}
              </div>
            </div>
          )}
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
