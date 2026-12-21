import Updates from '../components/Updates';
import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ShieldAlert, Plus, Trash2, Edit2, Save, X, CheckCircle, AlertCircle, Sparkles, MessageSquare, Wrench, BookOpen, Terminal, Settings, Activity, Send, Upload, Download, Check, FileJson, Tag, Filter, Loader2, History, Play, Star, Clock, Film, Lock, ChevronDown, ChevronUp, RotateCcw, Search } from 'lucide-react';
import { collection, query, getDocs, addDoc, updateDoc, deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { parseTemplateMetadata, TemplateVersionEntry } from '../lib/templateUtils';

export interface SeedanceTemplate {
  id?: string;
  name: string;
  category: string;
  instruction: string;
  group?: 'universal' | 'seedance' | 'omni';
  tags?: string[];
  status?: 'published' | 'draft';
  active?: boolean;
  usageCount?: number;
  lastUsedAt?: string;
  imageAvgRating?: number | null;
  videoAvgRating?: number | null;
  ratedPostsCount?: number;
  version?: number;
  versionHistory?: TemplateVersionEntry[];
  updatedAt?: string;
}

const CATEGORIES = [
  { id: 'scrub', label: 'Scrub' },
  { id: 'butter', label: 'Whipped Butter' },
  { id: 'shaveOil', label: 'Shave Oil' },
  { id: 'gelWash', label: 'Gel Wash' }
];

const normalizeCategory = (catStr: string): string => {
  if (!catStr) return 'scrub';
  const val = catStr.trim().toLowerCase();
  
  if (val === 'scrub' || val.includes('scrub') || val.includes('سنفرة') || val.includes('مقشر')) {
    return 'scrub';
  }
  if (
    val === 'butter' || 
    val === 'whipped butter' || 
    val.includes('butter') || 
    val.includes('زبدة')
  ) {
    return 'butter';
  }
  if (
    val === 'shaveoil' || 
    val === 'shave oil' || 
    val === 'shave_oil' || 
    val.includes('shave') || 
    val.includes('حلاقة') || 
    val.includes('زيت')
  ) {
    return 'shaveOil';
  }
  if (
    val === 'gelwash' || 
    val === 'gel wash' || 
    val === 'gel_wash' || 
    val.includes('gel') || 
    val.includes('wash') || 
    val.includes('استحمام') || 
    val.includes('غسول')
  ) {
    return 'gelWash';
  }
  
  for (const cat of CATEGORIES) {
    if (cat.label.toLowerCase() === val || cat.id.toLowerCase() === val) {
      return cat.id;
    }
  }
  
  return 'scrub';
};

const normalizeName = (nameStr: string): string => {
  if (!nameStr) return '';
  return nameStr.trim().toLowerCase().replace(/\s+/g, ' ');
};

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  enabled: boolean;
  associatedModel?: string;
}

export interface AgentTool {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export default function SuperAdmin() {
  const navigate = useNavigate();
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [templates, setTemplates] = useState<SeedanceTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTemplate, setEditingTemplate] = useState<SeedanceTemplate | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);

  // Import / Export & Bulk Delete States
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [importMode, setImportMode] = useState<'append' | 'overwrite' | null>(null);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
  const [deleteConfirmSkillId, setDeleteConfirmSkillId] = useState<string | null>(null);
  const [importProgressTotal, setImportProgressTotal] = useState<number>(0);
  const [importProgressCurrent, setImportProgressCurrent] = useState<number>(0);
  const [importProgressStage, setImportProgressStage] = useState<'deleting' | 'inserting' | 'completed' | null>(null);

  // Filter States
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'all' | 'any'>('any');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'deactivated'>('all');
  const [groupFilter, setGroupFilter] = useState<'all' | 'seedance' | 'omni'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'default' | 'usage_desc' | 'rating_desc' | 'updated_desc'>('default');
  const [expandedCardPreviewId, setExpandedCardPreviewId] = useState<string | null>(null);
  const [historyModalTemplate, setHistoryModalTemplate] = useState<SeedanceTemplate | null>(null);
  const [restoringVersion, setRestoringVersion] = useState<boolean>(false);

  const isSeedance25Tpl = (t: SeedanceTemplate) =>
    t.group === 'seedance' ||
    (typeof t.name === 'string' && t.name.toLowerCase().includes('seedance25')) ||
    (typeof t.instruction === 'string' && t.instruction.includes('TEMPLATE SD25-'));

  // Edit State for Tags Input
  const [templateTagsInput, setTemplateTagsInput] = useState<string>('');
  
  // Custom notifications feedback
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<'legacy' | 'agent' | 'skills' | 'updates'>('legacy');
  
  // Agent Chat States
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'model'; text: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  // Template Fixing Agent States
  const [fixingTemplate, setFixingTemplate] = useState<SeedanceTemplate | null>(null);
  const [fixingModalOpen, setFixingModalOpen] = useState(false);
  const [fixingMessages, setFixingMessages] = useState<{ role: 'user' | 'model'; text: string; fixedInstruction?: string; issues?: string[] }[]>([]);
  const [fixingInput, setFixingInput] = useState('');
  const [fixingLoading, setFixingLoading] = useState(false);
  const [fixingIssues, setFixingIssues] = useState<string[]>([]);
  const [proposedText, setProposedText] = useState<string | null>(null);
  const [proposedExplanation, setProposedExplanation] = useState<string | null>(null);
  const [groundWithSearch, setGroundWithSearch] = useState(false);

  // Skills & Tools States
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const [tools, setTools] = useState<AgentTool[]>([]);
  const [editingSkill, setEditingSkill] = useState<AgentSkill | null>(null);
  const [isAddingNewSkill, setIsAddingNewSkill] = useState(false);

  // Dynamically extract all available tags from the current templates
  const allAvailableTags = React.useMemo(() => {
    const tagsSet = new Set<string>();
    templates.forEach(t => {
      if (t.tags && Array.isArray(t.tags)) {
        t.tags.forEach(tag => {
          const trimmed = tag.trim();
          if (trimmed) tagsSet.add(trimmed);
        });
      }
    });
    return Array.from(tagsSet).sort();
  }, [templates]);

  // Filtered & Sorted templates
  const filteredTemplates = React.useMemo(() => {
    const filtered = templates.filter(template => {
      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const meta = parseTemplateMetadata(template);
        const matchesSearch =
          (template.name || '').toLowerCase().includes(q) ||
          (template.instruction || '').toLowerCase().includes(q) ||
          meta.templateCode.toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }

      // Model group filter
      if (groupFilter !== 'all') {
        const isSd = isSeedance25Tpl(template);
        if (groupFilter === 'seedance' && !isSd) return false;
        if (groupFilter === 'omni' && isSd) return false;
      }

      // Category filter
      if (selectedCategories.length > 0) {
        const normalizedTemplateCategory = normalizeCategory(template.category);
        if (!selectedCategories.includes(normalizedTemplateCategory)) {
          return false;
        }
      }

      // Tags filter
      if (selectedTags.length > 0) {
        const templateTags = template.tags || [];
        if (tagMatchMode === 'all') {
          const hasAll = selectedTags.every(st => templateTags.includes(st));
          if (!hasAll) return false;
        } else {
          const hasAny = selectedTags.some(st => templateTags.includes(st));
          if (!hasAny) return false;
        }
      }

      // Status filter
      if (statusFilter !== 'all') {
        const isDraft = template.status === 'draft';
        if (statusFilter === 'published' && isDraft) return false;
        if (statusFilter === 'draft' && !isDraft) return false;
      }

      // Active filter
      if (activeFilter !== 'all') {
        const isActive = template.active !== false;
        if (activeFilter === 'active' && !isActive) return false;
        if (activeFilter === 'deactivated' && isActive) return false;
      }

      return true;
    });

    if (sortBy === 'usage_desc') {
      return [...filtered].sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0));
    }
    if (sortBy === 'rating_desc') {
      const avgOf = (t: SeedanceTemplate) => {
        const vals = [t.imageAvgRating, t.videoAvgRating].filter((v): v is number => typeof v === 'number');
        return vals.length > 0 ? vals.reduce((s, x) => s + x, 0) / vals.length : 0;
      };
      return [...filtered].sort((a, b) => avgOf(b) - avgOf(a));
    }
    if (sortBy === 'updated_desc') {
      return [...filtered].sort((a, b) => {
        const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return tB - tA;
      });
    }
    return filtered;
  }, [templates, searchQuery, sortBy, groupFilter, selectedCategories, selectedTags, tagMatchMode, statusFilter, activeFilter]);

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setErrorMessage(null);
    setTimeout(() => {
      setSuccessMessage(current => current === msg ? null : current);
    }, 5000);
  };

  const showError = (msg: string) => {
    setErrorMessage(msg);
    setSuccessMessage(null);
    setTimeout(() => {
      setErrorMessage(current => current === msg ? null : current);
    }, 6000);
  };

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (user) {
        fetchTemplates();
        fetchSkillsAndTools();
        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          if (userDoc.exists() && userDoc.data().geminiApiKey) {
            setHasApiKey(true);
          } else {
            setHasApiKey(false);
          }
        } catch (err) {
          console.error("Error checking user API key:", err);
          setHasApiKey(false);
        }
      } else {
        setLoading(false);
        setHasApiKey(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const fetchSkillsAndTools = async () => {
    try {
      let fetchedSkills: AgentSkill[] = [];
      try {
        const skillsCol = collection(db, 'agentSkills');
        const skillsSnap = await getDocs(skillsCol);
        skillsSnap.forEach(d => {
          fetchedSkills.push({ ...d.data(), id: d.id } as AgentSkill);
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'agentSkills');
      }
      setSkills(fetchedSkills);
 
      let fetchedTools: AgentTool[] = [];
      try {
        const toolsCol = collection(db, 'agentTools');
        const toolsSnap = await getDocs(toolsCol);
        toolsSnap.forEach(d => {
          fetchedTools.push({ ...d.data(), id: d.id } as AgentTool);
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'agentTools');
      }
      setTools(fetchedTools);
    } catch (error: any) {
      console.error("Error fetching skills and tools:", error);
      let errMsg = "حدث خطأ أثناء تحميل المهارات والأدوات.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };
 
  const toggleSkill = async (skillId: string, currentEnabled: boolean) => {
    try {
      try {
        await updateDoc(doc(db, 'agentSkills', skillId), { enabled: !currentEnabled });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `agentSkills/${skillId}`);
      }
      setSkills(skills.map(s => s.id === skillId ? { ...s, enabled: !currentEnabled } : s));
      showSuccess("تم تحديث حالة المهارة بنجاح.");
    } catch (err: any) {
      console.error("Error toggling skill:", err);
      let errMsg = "فشل تحديث المهارة في قاعدة البيانات.";
      try {
        const parsed = JSON.parse(err.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };
 
  const toggleTool = async (toolId: string, currentEnabled: boolean) => {
    try {
      try {
        await updateDoc(doc(db, 'agentTools', toolId), { enabled: !currentEnabled });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `agentTools/${toolId}`);
      }
      setTools(tools.map(t => t.id === toolId ? { ...t, enabled: !currentEnabled } : t));
      showSuccess("تم تحديث حالة الأداة بنجاح.");
    } catch (err: any) {
      console.error("Error toggling tool:", err);
      let errMsg = "فشل تحديث الأداة في قاعدة البيانات.";
      try {
        const parsed = JSON.parse(err.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };
 
  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSkill) return;
    try {
      if (isAddingNewSkill) {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'agentSkills'), {
            name: editingSkill.name,
            description: editingSkill.description,
            instructions: editingSkill.instructions,
            enabled: editingSkill.enabled ?? true,
            associatedModel: editingSkill.associatedModel || 'universal',
            createdAt: new Date().toISOString()
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'agentSkills');
          throw err;
        }
        setSkills([...skills, { ...editingSkill, id: docRef.id }]);
        showSuccess("تمت إضافة المهارة الجديدة بنجاح.");
      } else {
        try {
          await updateDoc(doc(db, 'agentSkills', editingSkill.id), {
            name: editingSkill.name,
            description: editingSkill.description,
            instructions: editingSkill.instructions,
            associatedModel: editingSkill.associatedModel || 'universal'
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `agentSkills/${editingSkill.id}`);
          throw err;
        }
        setSkills(skills.map(s => s.id === editingSkill.id ? editingSkill : s));
        showSuccess("تم تعديل المهارة وحفظها بنجاح.");
      }
      setEditingSkill(null);
      setIsAddingNewSkill(false);
    } catch (err: any) {
      console.error("Error saving skill:", err);
      let errMsg = "فشل حفظ المهارة.";
      try {
        const parsed = JSON.parse(err.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };

  const handleDeleteSkill = async (id: string) => {
    try {
      try {
        await deleteDoc(doc(db, 'agentSkills', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `agentSkills/${id}`);
        throw err;
      }
      setSkills(skills.filter(s => s.id !== id));
      showSuccess("تم حذف المهارة بنجاح.");
    } catch (error: any) {
      console.error("Error deleting skill:", error);
      let errMsg = "حدث خطأ أثناء حذف المهارة.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };

  const handleSendAgentMessage = async (textToSend?: string) => {
    const text = textToSend || chatInput;
    if (!text.trim() || chatLoading) return;

    if (!textToSend) setChatInput('');

    const newUserMsg = { role: 'user' as const, text };
    const updatedMessages = [...chatMessages, newUserMsg];
    setChatMessages(updatedMessages);
    setChatLoading(true);
    setAgentLogs([]);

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

      const apiMessages = updatedMessages.map(msg => ({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.text }]
      }));

      const res = await fetch('/api/template-agent/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({ messages: apiMessages })
      });

      if (!res.ok) {
        const text = await res.text();
        let errorMessage = text;
        try {
          const parsed = JSON.parse(text);
          if (parsed && parsed.error) {
            errorMessage = parsed.error;
          }
        } catch (_) {
          // ignore
        }
        throw new Error(errorMessage);
      }

      const data = await res.json();
      setChatMessages(prev => [...prev, { role: 'model', text: data.text }]);
      if (data.logs) {
        setAgentLogs(data.logs);
        setShowLogs(true);
      }
      
      // Refresh templates
      fetchTemplates();

    } catch (err: any) {
      console.error("Error communicating with Template Agent:", err);
      let friendlyError = err.message || err;
      if (friendlyError.includes("GEMINI_API_KEY environment variable is missing")) {
        friendlyError = "مفتاح Gemini API غير مهيأ. يرجى تهيئة المفتاح في صفحة الإعدادات لتفعيل عميل القوالب الذكي.";
        setHasApiKey(false);
      }
      showError(`حدث خطأ أثناء التواصل مع العميل: ${friendlyError}`);
    } finally {
      setChatLoading(false);
    }
  };

  const handleReset = async () => {
    setLoading(true);
    setResetConfirm(false);
    try {
      const q = query(collection(db, 'seedanceTemplates'));
      const snapshot = await getDocs(q);
      for (const docSnap of snapshot.docs) {
        await deleteDoc(doc(db, 'seedanceTemplates', docSnap.id));
      }
      await seedInitialTemplates();
      showSuccess("تمت إعادة تعيين القوالب الافتراضية بنجاح.");
    } catch (error: any) {
      console.error("Error resetting templates:", error);
      let errMsg = "حدث خطأ أثناء إعادة تعيين القوالب.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  const fetchTemplates = async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'seedanceTemplates'));
      const snapshot = await getDocs(q);
      if (snapshot.empty) {
        // We will seed the initial hardcoded templates on the first load if it's empty
        await seedInitialTemplates();
      } else {
        const fetched = snapshot.docs.map(docSnap => ({ ...docSnap.data(), id: docSnap.id } as SeedanceTemplate));
        setTemplates(fetched);
      }
    } catch (error: any) {
      console.error("Error fetching templates:", error);
      let errMsg = "حدث خطأ أثناء تحميل القوالب.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  const getDefaultTemplates = (): Omit<SeedanceTemplate, 'id'>[] => {
    return [
      {
        name: 'سنفرة تقليدية 1',
        category: 'scrub',
        instruction: `1. First, extract the core organic ingredients from the Product Description.
2. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"The [PRODUCT_NAME] in the reference image centered on a warm, minimalist stone or cream-toned surface, with fresh organic ingredients are styled around the jar: [EXTRACTED_INGREDIENTS]. Warm, diffused natural light illuminates the scene evenly."
Make sure you replace [PRODUCT_NAME] with the actual Product Name and [EXTRACTED_INGREDIENTS] with your extracted ingredients.

3. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A cosmetics commercial of a female right hand entering the scene, taking a scoop of the wet substance. The camera cuts to a close-up shot of her using the index and middle fingers to spread the mixture on the left inner forearm in a deliberate movement. The substance behave like a fruit jam, a semi-translucent, granular substance.The substance has the consistency of a thick, wet, a jam-like slurry wet mixture. It is spread in an uneven, somewhat oval patch midway between the wrist and the elbow. The index finger of the opposite hand (featuring a long, almond-shaped manicure) is actively pressing into and smearing the product."`,
        tags: ['عضوي', 'مكونات', 'ماكرو', 'Organic', 'Macro']
      },
      {
        name: 'سنفرة الحمام 2',
        category: 'scrub',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"Put the [PRODUCT_NAME] in the reference image on a minimalist bathroom setup, having wet or vaporized environment."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A female hand enters the frame and gently picks up an open jar. The camera shifts to reveal an upper shot of a Saudi woman in her 20s. It’s a headshot: she wears a simple, authentic Saudi headscarf and abaya).\\nShe lifts the open jar close to her nose and enjoys its scent. Her eyes are already half-closed, and a subtle, almost imperceptible smile forms—quietly expressing enjoyment and freshness.\\nThen she opens her eyes—not looking at the jar, but directly into the camera. The eye contact lasts for only half a second. No words. No exaggerated emotion. Just a calm, intriguing look, as if she’s holding a secret the viewer doesn’t yet understand—something they’re missing.\\nShe then pulls the jar slightly closer to herself, almost protectively. Her gaze drops back to it, and she closes her eyes again, returning to the moment.\\nThroughout the scene, her performance feels natural and refined, with Hollywood-level subtlety."`,
        tags: ['سعودي', 'حمام', 'هدوء', 'Saudi', 'Bathroom', 'Calm']
      },
      {
        name: 'زبدة الجسم 1',
        category: 'butter',
        instruction: `1. First, extract the core organic ingredients from the Product Description that reflect the product's scent.
2. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"The [PRODUCT_NAME] Whipped Shea Body Butter jar as shown in the reference image, centered on a warm, minimalist stone or cream-toned surface. The jar is open, lid placed beside it, revealing the whipped texture inside. Fresh organic ingredients that reflect the product's scent are styled loosely around it — [EXTRACTED_INGREDIENTS] — alongside a soft curl of raw shea butter. Warm, diffused natural light illuminates the scene evenly."
Make sure you replace [PRODUCT_NAME] with the actual Product Name and [EXTRACTED_INGREDIENTS] with your extracted ingredients.

3. The Video Prompt must be EXACTLY the following text, do not change a single word:
"[00:00-00:04] Camera: Macro close-up, slight dolly-in. Action: A female right hand featuring a long, almond-shaped French manicure enters the frame and scoops a generous portion of a dense, cosmetic substance from the open wide-mouth jar in the reference image using only her index finger. The product behaves like stiff whipped cream, exhibiting high cohesion and holding its shape perfectly on the fingertip. The substance has a completely matte, velvety, 100% opaque and non-reflective surface.
[00:04-00:08] Camera: Hard cut to an extreme macro close-up of a left inner forearm midway between the wrist and the elbow. Action: The index and middle fingers press firmly into the skin, spreading the whipped substance in a deliberate, smooth, downward stroke to create an oval patch. As the fingers smooth the product outward, the thick texture thins effortlessly.
Style: High-end cosmetics commercial ad, photorealistic, premium studio lighting with soft shadows, shallow depth of field.
(no subtitles)"`,
        tags: ['ماكرو', 'مخفوق', 'ملمس', 'Macro', 'Texture']
      },
      {
        name: 'زيت الحلاقة 1',
        category: 'shaveOil',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of the [PRODUCT_NAME] Moisturizing Shave Oil placed on a bathroom counter or shower shelf. The bottle is upright with the pump visible, label clearly readable. Soft natural or warm indoor lighting, slightly imperfect composition. The exact product as in the reference image is casually positioned with the label and title visible. Subtle water droplets or moisture on the surface. Minimal, real-life background. Shot like a smartphone photo, natural shadows, no studio lighting, authentic everyday setting."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A realistic user-generated style skincare video filmed in a natural bathroom environment.
0:00 – 0:01 | Product Hook (1s)
Quick handheld shot of a Saudi female hand entering the scene and grabbing the shave oil bottle.
0:01 – 0:02.5 | Instant Dispense (1.5s)
Hard cut to action already in progress: The same hand holds the bottle tilted over a bare forearm lying horizontally in frame. A glossy, clear ribbon of gel flows vertically from the pump, entering the scene from the top and landing in a smooth, controlled stream onto the inner forearm skin. The gel is slightly viscous and fully transparent, catching the light as it settles on the skin surface. No bottle visible — only the flowing ribbon of gel entering frame from the top.
0:02.5 – 0:04 | Extreme Macro Texture (1.5s)
Hard cut to extreme close-up macro shot at very short distance. The gel is already resting on the forearm skin. Camera focuses tightly on the gel surface: its glass-clear transparency, subtle viscosity, and the way the ambient light refracts through it. The gel slowly begins to spread and thin at its edges under its own weight. Very shallow depth of field, strong background blur. Subtle natural forearm micro-movements to keep it organic. Smartphone macro lens feel, highly tactile and mesmerizing shot.
0:04 – 0:06.5 | Gel-to-Oil Transformation (2.5s)
Hard cut to close-up. The fingers of the opposite hand (almond-shaped manicure, visible only to mid-hand) are already working the gel slowly across the forearm. As the product is pressed and spread, it visibly transitions from a clear, slightly structured gel into a weightless, silky oil sheen — the forearm skin shifts from matte to a smooth, luminous, hydrated finish. The motion is slow and deliberate. No foam, no suds — only a frictionless, effortless glide that makes the transformation itself the visual payoff.
0:06.5 – 0:08 | Casual End Frame (1.5s)
Hard cut to the forearm, now carrying a clean, luminous oil sheen — skin visibly moisturized and gleaming. The same hand lifts the product bottle directly up toward the lens, label facing camera and remaining readable — a triumphant, authentic UGC-style presentation, giving the product a casual, playful slight shake gesture of approval."`,
        tags: ['واقعي', 'حمام', 'روتين', 'UGC', 'Bathroom', 'Routine']
      },
      {
        name: 'جل الاستحمام 1',
        category: 'gelWash',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [foaming gel wash product] placed on a bathroom counter or shower shelf with the bottle is upright with a flip-top cap, label clearly visible and readable. Soft natural or warm indoor lighting, slightly imperfect composition. The exact product as in the image is casually positioned with the label and title visible. Subtle water droplets or moisture on the surface. Minimal, real-life background. Shot like a smartphone photo, natural shadows, no studio lighting, authentic everyday setting."
Make sure you replace [foaming gel wash product] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A realistic user-generated style skincare video filmed in a natural bathroom environment. 

0:00 – 0:01 | Product Hook (1s)
Quick handheld shot of a Saudi female's hand entering the scene and grabs the foaming gel wash.
0:01 – 0:02.5 | Instant Dispense (1.5s)
Hard cut to action already in progress:
The same hand holding a wet spherical nylon fine mesh bath pouf close to the camera. while a glossy thin ribbon of clear wash gel flows vertically entering the scene from the top (the gel is entering the frame pouring in a thin flow from the top suggesting the bottle is placed at the top but out of the frame, no bottle visible at all). The gel slightly stretches before settling precisely into the intricate, ruffled folds of the very wet pouf's mesh.

0:02.5 – 0:04 | Extreme Macro Texture (1.5s)
Hard cut to extreme close-up macro shot at very short distance.
The gel is already sitting on the highly wet pouf held by the same female hand.
Camera focuses tightly on the gel surface: glossy reflections, thickness, transparency.
The gel slowly spreads between the pouf fibers.
Very shallow depth of field, strong background blur.
Subtle natural hand micro-movements to keep it organic.
Smartphone macro lens feel, highly tactile and mesmerizing shot.

0:04 – 0:06.5 | Foam Expansion (2.5s)
Hard cut to close-up.
The pouf is already being pressed with same hand (only one hand is being used) and the foam is rapidly building and expanding outward through the mesh.
As pressure increases, dense, creamy foam pushes through the pouf holes in a soft, satisfying way.
Foam forms soft peaks and airy clusters.
Some foam slowly spills and drops naturally.
This ends with the hand still holding the exact same pouf with the foam, no pouf release happens.

0:06.5 – 0:08 | Casual End Frame (1.5s)
Hard cut to the same hand that is already slightly covered with foam while lifting the exact product directly up to the lens with the label faces camera briefly and remains readable, a shot of a triumphant, authentic UGC-style presentation, giving the product a casual, playful slight shake gesture of approval."`,
        tags: ['واقعي', 'رغوة', 'ماكرو', 'UGC', 'Foam', 'Macro']
      },
      {
        name: 'زيت حلاقة - سيناريو السرير والمسبح',
        category: 'shaveOil',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of the [PRODUCT_NAME] placed on a textured white quilted bedspread background with soft folds. The clear pump bottle is lying casually on the fabric with its bronze dispenser visible and the brand label clearly readable. Soft natural room lighting, slightly imperfect composition with natural shadows. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural environment.
0:00 – 0:02 | Product Hook (2s)
Top-down static camera shot of a textured white quilted bedspread background with soft folds. A clear pump bottle containing **[PRODUCT_COLOR]** Shave Oil with a bronze dispenser lies on the fabric. A hand enters the frame and grasps the bottle.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a handheld camera shot with a slight drift. The hand holds the **[PRODUCT_COLOR]** Shave Oil bottle upright against a blurred bedroom background with a **[SCENT_COLOR_THEME]** blanket and a rolled white towel. The fluid shows slight viscous movement as the hand pumps the dispenser while backlit by a window with a soft ambient fill.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a high-angle tracking shot directly over clear blue pool water with dynamic surface ripples and sun glints. The hand holds the **[PRODUCT_COLOR]** Shave Oil bottle horizontally over the rippling water, then releases it. The bottle drops, bobs, and floats under bright direct sunlight creating sharp caustics.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a static top-down camera close-up of turbulent pool water reflecting bright light. The **[PRODUCT_COLOR]** Shave Oil bottle drifts towards the top right as the water continues to ripple under harsh sunlight with high-contrast water caustics, showcasing internal refraction within the clear vessel."`,
        tags: ['مسبح', 'سرير', 'طبيعي', 'Pool', 'Bed', 'Natural']
      },
      {
        name: 'جل الاستحمام - سيناريو الاستوديو الحديث',
        category: 'gelWash',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] product placed on a white studio table with a curved light blue paper backdrop. The bottle is upright with its flip-top cap visible, brand label clearly readable. Harsh directional spotlight from the left casting a sharp diagonal shadow, slightly imperfect composition. Shot like a smartphone photo with distinct natural shadows, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a studio environment.
0:00 – 0:01.5 | Product Hook (1.5s)
White studio table surface with a curved light blue paper backdrop. A glossy, thick stream of **[PRODUCT_COLOR]** Gel Wash fluid pours directly onto a bottle cap, pooling and dripping over the edges in a continuous stream. Harsh directional spotlight from the left casting a sharp diagonal shadow.
0:01.5 – 0:03 | Instant Dispense (1.5s)
Hard cut to a steady shot with a white seamless backdrop in a cluttered studio environment. Referencing the mechanism in flip-flop cap open.jpg, a hand squeezes the bottle to release the product. Two hands present a **[PRODUCT_COLOR]** translucent Gel Wash bottle directly to the camera, holding it steady under behind-the-scenes studio lighting with a silver reflector visible.
0:03 – 0:04.5 | Extreme Macro Texture (1.5s)
Hard cut to a flat, bright studio shot against a vibrant **[SCENT_COLOR_THEME]** backdrop and surface. A **[PRODUCT_COLOR]** Gel Wash bottle lies horizontally, surrounded by a puddle of dense, bubbly white foam that slowly spreads outward.
0:04.5 – 0:06 | Foam Expansion (1.5s)
Hard cut to bright, flattering frontal studio lighting against a vibrant **[SCENT_COLOR_THEME]** seamless background. A woman holds a foaming **[PRODUCT_COLOR]** Gel Wash bottle near her face and gently blows a large puff of white foam directly toward the camera lens.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up with soft, elegant rim lighting emphasizing fluid translucency against a smooth, light blue gradient studio background. A thick, **[PRODUCT_COLOR]** gel is squeezed from the bottle as shown in flip-flop cap open.jpg, pouring in a continuous, viscous ribbon onto the golden cap of the Gel Wash bottle, pooling heavily before sliding down the wet label for a polished visual payoff."`,
        tags: ['استوديو', 'حديث', 'إضاءة', 'Studio', 'Modern', 'Lighting']
      },
      {
        name: 'سيناريو شامل - سنفرة (مظهر المسبح المتتالي)',
        category: 'scrub',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] placed on the red brick coping of a swimming pool with rippling blue water behind. The large jar is upright with its metallic bronze screw lid tightly closed, brand label clearly readable. Bright natural daylight with strong shadows, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in an outdoor pool environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of the red brick coping of a swimming pool with rippling blue water behind. A large **[PRODUCT_COLOR]** Scrub jar with a metallic bronze screw lid rests statically in bright natural daylight with strong shadows.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a static medium shot on the red brick coping with a pool water background. The screw lid is twisted open, and a hand uses a 4-finger scoop to pull a generous amount of product from the jar. A smaller, identical **[PRODUCT_COLOR]** Scrub jar abruptly pops into view beside the larger jar in bright natural daylight using a distinct pop-in transition.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a sequential pop-in transition shot on the red brick coping. Multiple product containers, including varied **[PRODUCT_COLOR]** Scrub jars and matching brand packaging, pop into existence, stacking together cleanly in bright natural daylight.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Scrub jar and a small Scrub jar side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`,
        tags: ['شامل', 'مسبح', 'خارجي', 'Universal', 'Pool', 'Outdoor']
      },
      {
        name: 'سيناريو شامل - زيت حلاقة (مظهر المسبح المتتالي)',
        category: 'shaveOil',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] placed on the red brick coping of a swimming pool with rippling blue water behind. The bottle is upright with its pump dispenser visible, brand label clearly readable. Bright natural daylight with strong shadows, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in an outdoor pool environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of the red brick coping of a swimming pool with rippling blue water behind. A large **[PRODUCT_COLOR]** Shave Oil bottle with a metallic bronze pump dispenser rests statically in bright natural daylight with strong shadows.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a static medium shot on the red brick coping with a pool water background. A hand depresses the pump dispenser to discharge a clean stream of oil. A smaller, identical **[PRODUCT_COLOR]** Shave Oil bottle abruptly pops into view beside the larger bottle in bright natural daylight using a distinct pop-in transition.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a sequential pop-in transition shot on the red brick coping. Multiple product containers, including varied **[PRODUCT_COLOR]** Shave Oil bottles and matching packaging variations, pop into existence, stacking together cleanly in bright natural daylight.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Shave Oil bottle and a small Shave Oil bottle side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`,
        tags: ['شامل', 'مسبح', 'خارجي', 'Universal', 'Pool', 'Outdoor']
      },
      {
        name: 'سيناريو شامل - جل الاستحمام (مظهر المسبح المتتالي)',
        category: 'gelWash',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] placed on the red brick coping of a swimming pool with rippling blue water behind. The bottle is upright with its flip-top cap visible, brand label clearly readable. Bright natural daylight with strong shadows, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in an outdoor pool environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of the red brick coping of a swimming pool with rippling blue water behind. A large **[PRODUCT_COLOR]** Gel Wash bottle with a metallic bronze flip-top lid rests statically in bright natural daylight with strong shadows.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a static medium shot on the red brick coping with a pool water background. Matching the presentation style of flip-flop cap open.jpg, a hand flips the lid cap open and squeezes the bottle to release a smooth ribbon of gel. A smaller, identical **[PRODUCT_COLOR]** Gel Wash bottle abruptly pops into view beside the larger bottle in bright natural daylight using a distinct pop-in transition.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a sequential pop-in transition shot on the red brick coping. Multiple product containers, including varied **[PRODUCT_COLOR]** Gel Wash bottles and matching product options, pop into existence, stacking together cleanly in bright natural daylight.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Gel Wash bottle and a small Gel Wash bottle side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`,
        tags: ['شامل', 'مسبح', 'خارجي', 'Universal', 'Pool', 'Outdoor']
      },
      {
        name: 'سيناريو شامل - زبدة الجسم (مظهر المسبح المتتالي)',
        category: 'butter',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] placed on the red brick coping of a swimming pool with rippling blue water behind. The jar is upright with its metallic bronze screw lid tightly closed, brand label clearly readable. Bright natural daylight with strong shadows, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in an outdoor pool environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of the red brick coping of a swimming pool with rippling blue water behind. A large **[PRODUCT_COLOR]** Whipped Butter jar with a metallic bronze screw lid rests statically in bright natural daylight with strong shadows.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a static medium shot on the red brick coping with a pool water background. The screw lid is turned open, and a hand uses an index finger to scoop out a dollop of thick cream. A smaller, identical **[PRODUCT_COLOR]** Whipped Butter jar abruptly pops into view beside the larger jar in bright natural daylight using a distinct pop-in transition.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a sequential pop-in transition shot on the red brick coping. Multiple product containers, including varied **[PRODUCT_COLOR]** Whipped Butter jars and matching layout items, pop into existence, stacking together cleanly in bright natural daylight.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Whipped Butter jar and a small Whipped Butter jar side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`,
        tags: ['شامل', 'مسبح', 'خارجي', 'Universal', 'Pool', 'Outdoor']
      },
      {
        name: 'حملة روتين - جل الاستحمام (تركيز الساعد)',
        category: 'gelWash',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] bath products sitting on a shower shelf. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the bottles. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops gently cascade down the bottles under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white shower wall tiles and a chrome showerhead in the background. Mirroring the movement shown in flip-flop cap open.jpg, a hand opens the cap and squeezes a clear plastic bottle to dispense bright, transparent **[PRODUCT_COLOR]** Gel Wash. The bottle features a copper cap and a coordinating brand label under bright overhead light.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up shot with a slight pan down. A hand vigorously rubs a thick, opaque white foam in swirling motions over a wet forearm skin surface. The expanding foam coats the forearm evenly under bright, even lighting highlighting the glossy wet skin and matte foam texture.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a slow-motion tracking shot down the forearm. Clean shower water rinses the foam away completely, leaving the bare forearm looking radiant, heavily hydrated, and beautifully beaded with water droplets against glistening wet shower tiles."`,
        tags: ['حملة', 'روتين', 'دش', 'الساعد', 'Routine', 'Shower', 'Forearm']
      },
      {
        name: 'حملة روتين - سنفرة (تركيز الساعد)',
        category: 'scrub',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] bath products sitting on a shower shelf. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the tubs. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops gently cascade down the containers under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white and grey shower tiles in the background. A hand unscrews the lid of a wide, flat tub of **[PRODUCT_COLOR]** Scrub with a copper-rimmed lid, then uses a 4-finger scoop gesture to retrieve the product, catching clear reflections from the overhead shower lighting on its wet surface.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up downward pan along a wet forearm skin surface inside the shower. A hand smears a gritty, pale **[PRODUCT_COLOR]** scrub onto the wet forearm, spreading coarse exfoliation particles over the glistening skin under a bright overhead light that emphasizes the granular texture.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a sharp close-up tracking shot. A clean stream of water washes over the forearm, completely flushing away the scrub granules to reveal a polished, smooth, and revitalized bare skin surface under crisp directional shower lighting."`,
        tags: ['حملة', 'روتين', 'دش', 'الساعد', 'Routine', 'Shower', 'Forearm']
      },
      {
        name: 'حملة روتين - زيت حلاقة (تركيز الساعد)',
        category: 'shaveOil',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] products sitting on a shower shelf next to a razor. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the bottles. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops cascade down the bottles under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white tiles and a chrome shower fixture. A hand holds a pump bottle of **[PRODUCT_COLOR]** Shave Oil and a coordinating brand razor simultaneously, using a pumping motion to prime the product under bright, direct shower lighting.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to an extreme close-up shot focusing on a wet forearm skin surface in the shower. A hand pumps clear, viscous **[PRODUCT_COLOR]** oil onto the wet skin; the oil slowly drips down the forearm under high-contrast lighting that highlights its refractive properties.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up tracking shot along the skin surface. A razor glides smoothly down the forearm, cleanly removing the oil layer and leaving a bare, wet, glistening path beneath bright overhead light catching the water droplets."`,
        tags: ['حملة', 'روتين', 'دش', 'الساعد', 'Routine', 'Shower', 'Forearm']
      },
      {
        name: 'حملة روتين - زبدة الجسم (تركيز الساعد)',
        category: 'butter',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] products sitting on a bedroom vanity shelf. The background shows a cozy bedroom setting with a white bed and a dark red blanket. Soft, warm indoor lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a cozy bedroom environment.
0:00 – 0:02 | Product Hook (2s)
Medium shot of a warm bedroom setting with a white bed and a **[SCENT_COLOR_THEME]** blanket in the background. A beautifully curated vanity space displays a **[PRODUCT_COLOR]** container of Whipped Butter with its screw lid resting sitting next to an elegant decor piece under natural room lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a medium close-up shot in the dry indoor bedroom setting. The screw lid is twisted open, and a hand executes an index finger scoop to pick up a thick portion of cream. The container of **[PRODUCT_COLOR]** Whipped Butter is held directly towards the lens, showcasing the front label clearly under warm, natural room lighting.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up shot over a white bedsheet surface. A hand rubs the thick, opaque **[PRODUCT_COLOR]** cream into a dry forearm in long, smooth strokes, leaving rich trails that gradually blend completely into the skin under soft, warm indoor lighting.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a smooth, slow-motion beauty shot of the forearm held up to the light, fully moisturized with a subtle, healthy, non-greasy satin sheen, showcasing the deep skin hydration result under soft, flattering bedroom lighting."`,
        tags: ['حملة', 'روتين', 'سرير', 'الساعد', 'Routine', 'Bed', 'Forearm']
      },
      {
        name: 'سنفرة - ملمس العلبة والمكونات',
        category: 'scrub',
        instruction: `1. Construct the Image Prompt exactly as follows:
"A realistic product shot of [PRODUCT_NAME] jar surrounded by its key ingredients: [EXTRACTED_INGREDIENTS]. Bright studio lighting and vibrant aesthetic."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Elegant surface with [EXTRACTED_INGREDIENTS] styled around.
- SUBJECT & DETAILED ACTION: Hands hold and present a clear jar of [PRODUCT_NAME] scrub.
- LIGHTING, CAMERA & TRANSITION: Soft lighting, static focus.

[0:02-0:05] Scene 2:
- ENVIRONMENT & BACKGROUND: Inside the open jar.
- SUBJECT & DETAILED ACTION: A finger scoops a thick chunk of the scrub, pulling it upward. High yield stress, viscoelastic stretching occurs before the clump separates.
- LIGHTING, CAMERA & TRANSITION: Close-up macro tracking.

[0:05-0:07] Scene 3:
- ENVIRONMENT & BACKGROUND: High-density textured background.
- SUBJECT & DETAILED ACTION: Extreme macro shot of the [PRODUCT_NAME] scrub texture churning, showing micro-sparkles and dense crystalline aggregate.
- LIGHTING, CAMERA & TRANSITION: Macro cinematography, very shallow depth of field.

[0:07-0:10] Scene 4:
- ENVIRONMENT & BACKGROUND: Cozy space.
- SUBJECT & DETAILED ACTION: Fingers manipulate the scooped scrub, holding it above the jar, showing that the scooped chunk retains its structural integrity."`,
        tags: ['مكونات', 'ماكرو', 'ملمس', 'Ingredients', 'Macro', 'Texture']
      },
      {
        name: 'جل استحمام - تدفق ورغوة',
        category: 'gelWash',
        instruction: `1. Construct the Image Prompt exactly as follows:
"A beautiful high-contrast product shot of [PRODUCT_NAME] Gel Wash bottle placed upright, on a wet shelf, with subtle bubbles around the base."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Wet, glossy shelf setting with running water drops in background.
- SUBJECT & DETAILED ACTION: The [PRODUCT_NAME] bottle stands upright as thick, glossy [GEL_COLOR] gel pours onto its cap, pooling and cascading down the sides.
- LIGHTING, CAMERA & TRANSITION: Even overhead indoor lighting.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Cozy bathroom sink or shower area.
- SUBJECT & DETAILED ACTION: A hand squeezes the [PRODUCT_NAME] bottle, dispensing gel onto a wet palm, then rubs the palms together to create a rich, dense white lather.
- LIGHTING, CAMERA & TRANSITION: Warm studio-like lighting. High-angle static shot.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Close-up focusing on wet skin surface.
- SUBJECT & DETAILED ACTION: The lathered hands smooth the dense foam across a wet forearm in long, satisfying strokes.
- LIGHTING, CAMERA & TRANSITION: Bright, flattering lighting emphasizing the creamy, thick texture of the foam."`,
        tags: ['تدفق', 'رغوة', 'حمام', 'Flow', 'Foam', 'Bathroom']
      },
      {
        name: 'زيت حلاقة - طقوس الدش والساعد',
        category: 'shaveOil',
        instruction: `1. Construct the Image Prompt exactly as follows:
"A clean commercial image of [PRODUCT_NAME] Shave Oil bottle standing next to a sleek razor on a wet marble bathroom ledge."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Shaded corner of a luxurious bathtub or shower.
- SUBJECT & DETAILED ACTION: A hand lifts the [PRODUCT_NAME] bottle, showing water droplets clinging to the wet glass.
- LIGHTING, CAMERA & TRANSITION: Diffused wet-look lighting. Close-up.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Shower with running water drops on tiles.
- SUBJECT & DETAILED ACTION: The hand pumps a generous splash of clear, viscous [PRODUCT_NAME] oil directly onto a wet forearm.
- LIGHTING, CAMERA & TRANSITION: Bright backlight highlighting the refractive oil ribbon.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Highly wet skin focus.
- SUBJECT & DETAILED ACTION: A sleek razor is drawn smoothly down the forearm, parting the water and oil mixture to leave a perfectly clear, smooth, hydrated path.
- LIGHTING, CAMERA & TRANSITION: Slow-motion close-up tracking shot."`,
        tags: ['طقوس', 'حلاقة', 'دش', 'Ritual', 'Shave', 'Shower']
      },
      {
        name: 'زبدة الجسم - اللمسة والترطيب',
        category: 'butter',
        instruction: `1. Construct the Image Prompt exactly as follows:
"A highly stylized flat-lay of [PRODUCT_NAME] Body Butter jar open, with the cream visible, styled next to raw shea butter blocks and soft linen fabrics."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Soft-toned warm bedroom dresser or shelf.
- SUBJECT & DETAILED ACTION: A hand opens the jar of [PRODUCT_NAME] body butter, showing a thick, luxurious cream texture.
- LIGHTING, CAMERA & TRANSITION: Gentle side natural light. Static shot.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Cozy bedroom background with warm tones.
- SUBJECT & DETAILED ACTION: Fingers touch the creamy surface, scooping up a dollop of [PRODUCT_NAME] butter that holds its stiff whipped shape on the fingertip.
- LIGHTING, CAMERA & TRANSITION: Macro close-up.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Smooth, dry skin surface.
- SUBJECT & DETAILED ACTION: The scooped cream is spread onto a dry forearm in long, circular motions, leaving a rich, deeply hydrated glow.
- LIGHTING, CAMERA & TRANSITION: Bright, warm, flattering lighting showing the skin's healthy luster."`,
        tags: ['ترطيب', 'لمسة', 'سرير', 'Hydration', 'Touch', 'Bed']
      }
    ];
  };

  const seedInitialTemplates = async () => {
    try {
      const defaultTemplates = getDefaultTemplates();
      const added = [];
      for (const tpl of defaultTemplates) {
        let docRef;
        const newTemplateData = {
          ...tpl,
          group: tpl.group || 'universal',
          status: 'published' as const,
          active: true
        };
        try {
          docRef = await addDoc(collection(db, 'seedanceTemplates'), newTemplateData);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'seedanceTemplates');
          throw err;
        }
        added.push({ id: docRef.id, ...newTemplateData });
      }
      setTemplates(added);
    } catch (e: any) {
      console.error(e);
      let errMsg = "حدث خطأ أثناء بذر القوالب الافتراضية.";
      try {
        const parsed = JSON.parse(e.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTemplate) return;

    try {
      const parsedTags = templateTagsInput.split(',').map(t => t.trim()).filter(Boolean);
      const updatedTemplate: SeedanceTemplate = { 
        ...editingTemplate, 
        tags: parsedTags,
        status: editingTemplate.status || 'published',
        active: editingTemplate.active !== false
      };

      if (isAddingNew) {
        let docRef;
        const nowIso = new Date().toISOString();
        try {
          docRef = await addDoc(collection(db, 'seedanceTemplates'), {
            name: updatedTemplate.name,
            category: updatedTemplate.category,
            instruction: updatedTemplate.instruction,
            group: updatedTemplate.group || 'universal',
            tags: parsedTags,
            status: updatedTemplate.status,
            active: updatedTemplate.active,
            version: 1,
            versionHistory: [],
            updatedAt: nowIso
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'seedanceTemplates');
          throw err;
        }
        setTemplates([...templates, { ...updatedTemplate, id: docRef.id, version: 1, versionHistory: [], updatedAt: nowIso }]);
        showSuccess("تمت إضافة القالب الجديد بنجاح وحفظه في السحابة.");
      } else {
        if (!updatedTemplate.id) return;
        const originalTpl = templates.find(t => t.id === updatedTemplate.id);
        const currentVer = originalTpl?.version || 1;
        const nowIso = new Date().toISOString();
        const priorEntry: TemplateVersionEntry = {
          version: currentVer,
          instruction: originalTpl?.instruction || updatedTemplate.instruction,
          name: originalTpl?.name || updatedTemplate.name,
          category: originalTpl?.category || updatedTemplate.category,
          savedAt: originalTpl?.updatedAt || nowIso,
          changeNote: 'نسخة محفوظة تلقائياً قبل التعديل اليدوي'
        };
        const nextHistory = [priorEntry, ...(originalTpl?.versionHistory || [])].slice(0, 25);
        const nextVersion = currentVer + 1;

        try {
          await updateDoc(doc(db, 'seedanceTemplates', updatedTemplate.id), {
            name: updatedTemplate.name,
            category: updatedTemplate.category,
            instruction: updatedTemplate.instruction,
            group: updatedTemplate.group || 'universal',
            tags: parsedTags,
            status: updatedTemplate.status,
            active: updatedTemplate.active,
            version: nextVersion,
            versionHistory: nextHistory,
            updatedAt: nowIso
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `seedanceTemplates/${updatedTemplate.id}`);
          throw err;
        }
        const savedObj: SeedanceTemplate = {
          ...updatedTemplate,
          version: nextVersion,
          versionHistory: nextHistory,
          updatedAt: nowIso
        };
        setTemplates(templates.map(t => t.id === updatedTemplate.id ? savedObj : t));
        showSuccess(`تم تحديث القالب إلى الإصدار v${nextVersion} وحفظ النسخة السابقة في سجل الإصدارات.`);
      }
      setEditingTemplate(null);
      setTemplateTagsInput('');
      setIsAddingNew(false);
    } catch (error: any) {
      console.error("Error saving template", error);
      let errMsg = "حدث خطأ أثناء حفظ القالب.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };

  const handleRestoreTemplateVersion = async (template: SeedanceTemplate, entry: TemplateVersionEntry) => {
    if (!template.id) return;
    setRestoringVersion(true);
    try {
      const currentVer = template.version || 1;
      const nowIso = new Date().toISOString();
      const backupEntry: TemplateVersionEntry = {
        version: currentVer,
        instruction: template.instruction,
        name: template.name,
        category: template.category,
        savedAt: template.updatedAt || nowIso,
        changeNote: `نسخة محفوظة تلقائياً قبل استعادة الإصدار v${entry.version}`
      };
      const nextHistory = [backupEntry, ...(template.versionHistory || [])].slice(0, 25);
      const nextVersion = currentVer + 1;

      await updateDoc(doc(db, 'seedanceTemplates', template.id), {
        instruction: entry.instruction,
        name: entry.name || template.name,
        category: entry.category || template.category,
        version: nextVersion,
        versionHistory: nextHistory,
        updatedAt: nowIso
      });

      const restoredTpl: SeedanceTemplate = {
        ...template,
        instruction: entry.instruction,
        name: entry.name || template.name,
        category: entry.category || template.category,
        version: nextVersion,
        versionHistory: nextHistory,
        updatedAt: nowIso
      };

      setTemplates(prev => prev.map(t => (t.id === template.id ? restoredTpl : t)));
      setHistoryModalTemplate(restoredTpl);
      showSuccess(`تمت استعادة الإصدار v${entry.version} بنجاح (الإصدار النشط الآن v${nextVersion}).`);
    } catch (err: any) {
      console.error("Error restoring template version:", err);
      showError(err.message || "حدث خطأ أثناء استعادة الإصدار.");
    } finally {
      setRestoringVersion(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      try {
        await deleteDoc(doc(db, 'seedanceTemplates', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `seedanceTemplates/${id}`);
        throw err;
      }
      setTemplates(templates.filter(t => t.id !== id));
      setDeleteConfirmId(null);
      // Remove from selection if deleted
      setSelectedTemplateIds(prev => prev.filter(item => item !== id));
      showSuccess("تم حذف القالب بنجاح من قاعدة البيانات.");
    } catch (error: any) {
      console.error("Error deleting", error);
      let errMsg = "حدث خطأ أثناء حذف القالب.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };

  const handleToggleActive = async (template: SeedanceTemplate) => {
    if (!template.id) return;
    const newActive = template.active !== false ? false : true;
    try {
      try {
        await updateDoc(doc(db, 'seedanceTemplates', template.id), {
          active: newActive
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `seedanceTemplates/${template.id}`);
        throw err;
      }
      setTemplates(templates.map(t => t.id === template.id ? { ...t, active: newActive } : t));
      showSuccess(newActive ? "تم تفعيل القالب بنجاح." : "تم تعطيل القالب بنجاح.");
    } catch (error: any) {
      console.error("Error toggling template active state", error);
      let errMsg = "حدث خطأ أثناء تغيير حالة التفعيل.";
      try {
        const parsed = JSON.parse(error.message);
        if (parsed.error) errMsg = `خطأ في قاعدة البيانات: ${parsed.error}`;
      } catch (_) {}
      showError(errMsg);
    }
  };

  const computeSimpleWordDiff = (oldStr: string, newStr: string) => {
    if (!oldStr) oldStr = "";
    if (!newStr) newStr = "";
    
    // Split by words, preserving spaces and linebreaks
    const oldWords = oldStr.split(/(\s+)/);
    const newWords = newStr.split(/(\s+)/);
    
    const dp: number[][] = Array(oldWords.length + 1).fill(0).map(() => Array(newWords.length + 1).fill(0));
    
    for (let i = 1; i <= oldWords.length; i++) {
      for (let j = 1; j <= newWords.length; j++) {
        if (oldWords[i - 1] === newWords[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }
    
    const result: { type: 'common' | 'added' | 'removed'; text: string }[] = [];
    let i = oldWords.length;
    let j = newWords.length;
    
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && oldWords[i - 1] === newWords[j - 1]) {
        result.unshift({ type: 'common', text: oldWords[i - 1] });
        i--;
        j--;
      } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
        result.unshift({ type: 'added', text: newWords[j - 1] });
        j--;
      } else {
        result.unshift({ type: 'removed', text: oldWords[i - 1] });
        i--;
      }
    }
    return result;
  };

  const computeSimpleLineDiff = (oldStr: string, newStr: string) => {
    if (!oldStr) oldStr = "";
    if (!newStr) newStr = "";

    const oldLines = oldStr.split('\n');
    const newLines = newStr.split('\n');

    const dp: number[][] = Array(oldLines.length + 1).fill(0).map(() => Array(newLines.length + 1).fill(0));

    for (let i = 1; i <= oldLines.length; i++) {
      for (let j = 1; j <= newLines.length; j++) {
        if (oldLines[i - 1].trim() === newLines[j - 1].trim()) {
          dp[i][j] = dp[i - 1][j - 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }

    const result: { type: 'common' | 'added' | 'removed'; text: string }[] = [];
    let i = oldLines.length;
    let j = newLines.length;

    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && oldLines[i - 1].trim() === newLines[j - 1].trim()) {
        result.unshift({ type: 'common', text: oldLines[i - 1] });
        i--;
        j--;
      } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
        result.unshift({ type: 'added', text: newLines[j - 1] });
        j--;
      } else {
        result.unshift({ type: 'removed', text: oldLines[i - 1] });
        i--;
      }
    }
    return result;
  };

  const handleAnalyzeTemplate = async (template: SeedanceTemplate) => {
    setFixingLoading(true);
    setFixingIssues([]);
    try {
      const imageModel = 'gemini-3.1-flash-image-preview';
      const videoModel = template.group === 'seedance' ? 'seedance-2.5' : template.group === 'omni' ? 'gemini-omni-1.2-flash' : 'universal';

      const response = await fetch('/api/template-fixing-agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-API-Key': localStorage.getItem('user_api_key') || ''
        },
        body: JSON.stringify({
          instruction: template.instruction,
          mode: 'analyze',
          imageModel,
          videoModel,
          groundWithSearch
        })
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'حدث خطأ أثناء تحليل القالب.');
      }
      const data = await response.json();
      setFixingIssues(data.issues || []);
      if (data.explanation) {
        setFixingMessages(prev => [
          ...prev,
          { role: 'model', text: data.explanation, issues: data.issues }
        ]);
      }
    } catch (error: any) {
      console.error(error);
      setFixingMessages(prev => [
        ...prev,
        { role: 'model', text: `⚠️ فشل التحليل: ${error.message || 'حدث خطأ غير متوقع.'}` }
      ]);
    } finally {
      setFixingLoading(false);
    }
  };

  const handleApplyFix = async (template: SeedanceTemplate, fixType: string, customPrompt?: string) => {
    setFixingLoading(true);
    try {
      const userMsg = customPrompt || 
        (fixType === 'removeContradiction' ? 'إزالة التناقض بين تفاصيل الصورة والفيديو' :
         fixType === 'adhereImage' ? 'تعزيز الالتزام بصورة المنتج (موجه الصورة)' :
         fixType === 'adhereVideo' ? 'تعزيز الالتزام بتفاصيل صورة المنتج عبر جميع المشاهد (موجه الفيديو)' :
         fixType === 'fixHallucination' ? 'إصلاح تفاصيل الهلوسة والتشوه' : 'طلب تعديل مخصص');

      // Add user message to chat list
      setFixingMessages(prev => [...prev, { role: 'user', text: userMsg }]);

      const imageModel = 'gemini-3.1-flash-image-preview';
      const videoModel = template.group === 'seedance' ? 'seedance-2.5' : template.group === 'omni' ? 'gemini-omni-1.2-flash' : 'universal';

      const response = await fetch('/api/template-fixing-agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-API-Key': localStorage.getItem('user_api_key') || ''
        },
        body: JSON.stringify({
          instruction: template.instruction,
          mode: 'fix',
          fixType,
          userPrompt: customPrompt,
          imageModel,
          videoModel,
          groundWithSearch
        })
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'حدث خطأ أثناء تطبيق الإصلاح.');
      }
      const data = await response.json();
      setProposedText(data.fixedInstruction || null);
      setProposedExplanation(data.explanation || null);
      
      setFixingMessages(prev => [
        ...prev,
        { 
          role: 'model', 
          text: data.explanation || 'تم إعداد مقترح للتعديل. يرجى مراجعة التغييرات أدناه والموافقة عليها.',
          fixedInstruction: data.fixedInstruction
        }
      ]);
    } catch (error: any) {
      console.error(error);
      setFixingMessages(prev => [
        ...prev,
        { role: 'model', text: `⚠️ فشل التعديل: ${error.message || 'حدث خطأ غير متوقع.'}` }
      ]);
    } finally {
      setFixingLoading(false);
    }
  };

  const handleApproveFix = async () => {
    if (!fixingTemplate || !proposedText || !fixingTemplate.id) return;
    setFixingLoading(true);
    try {
      const currentVer = fixingTemplate.version || 1;
      const nowIso = new Date().toISOString();
      const priorEntry: TemplateVersionEntry = {
        version: currentVer,
        instruction: fixingTemplate.instruction,
        name: fixingTemplate.name,
        category: fixingTemplate.category,
        savedAt: fixingTemplate.updatedAt || nowIso,
        changeNote: proposedExplanation
          ? `قبل الإصلاح الذكي: ${proposedExplanation.slice(0, 90)}`
          : 'نسخة محفوظة تلقائياً قبل الإصلاح الذكي'
      };
      const nextHistory = [priorEntry, ...(fixingTemplate.versionHistory || [])].slice(0, 25);
      const nextVersion = currentVer + 1;

      try {
        await updateDoc(doc(db, 'seedanceTemplates', fixingTemplate.id), {
          instruction: proposedText,
          version: nextVersion,
          versionHistory: nextHistory,
          updatedAt: nowIso
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `seedanceTemplates/${fixingTemplate.id}`);
        throw err;
      }
      setTemplates(templates.map(t => t.id === fixingTemplate.id ? { ...t, instruction: proposedText, version: nextVersion, versionHistory: nextHistory, updatedAt: nowIso } : t));
      showSuccess(`تمت الموافقة على تعديلات الذكاء الاصطناعي وتحديث القالب إلى الإصدار v${nextVersion} (مع حفظ النسخة السابقة في السجل).`);
      setFixingModalOpen(false);
      setFixingTemplate(null);
      setProposedText(null);
      setProposedExplanation(null);
    } catch (error: any) {
      console.error(error);
      showError(error.message || "حدث خطأ أثناء حفظ التغييرات.");
    } finally {
      setFixingLoading(false);
    }
  };

  const escapeCSVField = (val: any): string => {
    if (val === undefined || val === null) return '';
    let str = String(val);
    if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
      str = '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  };

  const parseCSV = (text: string): string[][] => {
    const result: string[][] = [];
    let row: string[] = [];
    let inQuotes = false;
    let currentField = '';
    
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];
      
      if (inQuotes) {
        if (char === '"') {
          if (nextChar === '"') {
            currentField += '"';
            i++; // skip next quote
          } else {
            inQuotes = false;
          }
        } else {
          currentField += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          row.push(currentField);
          currentField = '';
        } else if (char === '\r' || char === '\n') {
          row.push(currentField);
          currentField = '';
          if (row.length > 0 && (row.length > 1 || row[0] !== '')) {
            result.push(row);
          }
          row = [];
          if (char === '\r' && nextChar === '\n') {
            i++;
          }
        } else {
          currentField += char;
        }
      }
    }
    
    if (currentField !== '' || row.length > 0) {
      row.push(currentField);
      if (row.length > 0 && (row.length > 1 || row[0] !== '')) {
        result.push(row);
      }
    }
    
    return result;
  };

  const handleExportTemplates = () => {
    try {
      const headers = ['name', 'category', 'instruction', 'group', 'tags'];
      const csvRows = [headers.join(',')];
      
      for (const t of templates) {
        const row = [
          escapeCSVField(t.name),
          escapeCSVField(t.category),
          escapeCSVField(t.instruction),
          escapeCSVField(t.group || 'universal'),
          escapeCSVField((t.tags || []).join(';'))
        ];
        csvRows.push(row.join(','));
      }
      
      const csvString = csvRows.join('\n');
      // Add UTF-8 BOM for Excel compatibility
      const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvString], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `seedance_templates_export_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showSuccess("تم تصدير القوالب بنجاح بصيغة CSV.");
    } catch (err: any) {
      console.error("Error exporting templates:", err);
      showError("حدث خطأ أثناء تصدير القوالب.");
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleImportTemplates = async (mode: 'append' | 'overwrite' | 'upsert' | 'update_only') => {
    if (!selectedFile) return;
    setLoading(true);
    try {
      const text = await selectedFile.text();
      const rows = parseCSV(text);
      if (rows.length < 2) {
        throw new Error("ملف CSV فارغ أو لا يحتوي على قوالب صالحة.");
      }
      
      const headers = rows[0].map(h => h.replace(/^\ufeff/, '').trim().toLowerCase());
      const nameIdx = headers.indexOf('name');
      const categoryIdx = headers.indexOf('category');
      const instructionIdx = headers.indexOf('instruction');
      const groupIdx = headers.indexOf('group');
      const tagsIdx = headers.indexOf('tags');
      
      if (nameIdx === -1 || instructionIdx === -1) {
        throw new Error("ملف CSV غير صالح. يجب أن يحتوي على أعمدة بالأسماء التالية على الأقل: 'name' و 'instruction'.");
      }

      const validTemplates: Omit<SeedanceTemplate, 'id'>[] = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (row.length === 0) continue;
        
        const name = row[nameIdx]?.trim();
        const instruction = row[instructionIdx] !== undefined ? row[instructionIdx].replace(/^\r?\n|\r?\n$/g, '') : '';
        if (!name || !instruction) {
          continue; // Skip lines missing name or instruction
        }
        
        const categoryRaw = categoryIdx !== -1 && row[categoryIdx] ? row[categoryIdx].trim() : 'scrub';
        const category = normalizeCategory(categoryRaw);
        const rawGroup = groupIdx !== -1 && row[groupIdx] ? row[groupIdx].trim() : 'universal';
        const isSd25 = name.toLowerCase().includes('seedance25') || instruction.includes('TEMPLATE SD25-');
        const group = isSd25 ? 'seedance' : rawGroup;
        const tagsVal = tagsIdx !== -1 && row[tagsIdx] ? row[tagsIdx].trim() : '';
        const tags = tagsVal ? tagsVal.split(';').map((t: string) => t.trim()).filter(Boolean) : (isSd25 ? ['Seedance 2.5', category] : []);
        
        validTemplates.push({
          name,
          category: category,
          instruction,
          group: group as any,
          tags
        });
      }

      if (validTemplates.length === 0) {
        throw new Error("لم يتم العثور على أي قوالب صالحة في الملف المستورد (تأكد من وجود اسم وتوجيهات لكل قالب).");
      }

      if (mode === 'overwrite') {
        const q = query(collection(db, 'seedanceTemplates'));
        const snapshot = await getDocs(q);
        setImportProgressStage('deleting');
        setImportProgressTotal(snapshot.size);
        setImportProgressCurrent(0);
        
        let deletedCount = 0;
        for (const docSnap of snapshot.docs) {
          await deleteDoc(doc(db, 'seedanceTemplates', docSnap.id));
          deletedCount++;
          setImportProgressCurrent(deletedCount);
        }
      }

      // Prepare operations
      let finalTemplatesToInsertOrUpdate: {
        action: 'insert' | 'update' | 'skip';
        id?: string;
        data: any;
      }[] = [];

      if (mode === 'overwrite' || mode === 'append') {
        finalTemplatesToInsertOrUpdate = validTemplates.map(t => ({
          action: 'insert',
          data: t
        }));
      } else {
        // Query current from Firestore to match by name
        const q = query(collection(db, 'seedanceTemplates'));
        const snapshot = await getDocs(q);
        const dbTemplates = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        })) as SeedanceTemplate[];

        for (const tpl of validTemplates) {
          const normImportName = normalizeName(tpl.name);
          const existing = dbTemplates.find(dbT => normalizeName(dbT.name) === normImportName);

          if (existing) {
            finalTemplatesToInsertOrUpdate.push({
              action: 'update',
              id: existing.id,
              data: {
                ...existing, // preserve custom attributes like status, active, etc.
                category: tpl.category,
                instruction: tpl.instruction,
                group: tpl.group || existing.group || 'universal',
                tags: tpl.tags || existing.tags || []
              }
            });
          } else {
            if (mode === 'upsert') {
              finalTemplatesToInsertOrUpdate.push({
                action: 'insert',
                data: {
                  ...tpl,
                  status: 'published',
                  active: true
                }
              });
            } else {
              finalTemplatesToInsertOrUpdate.push({
                action: 'skip',
                data: tpl
              });
            }
          }
        }
      }

      const activeOps = finalTemplatesToInsertOrUpdate.filter(op => op.action !== 'skip');
      setImportProgressStage('inserting');
      setImportProgressTotal(activeOps.length);
      setImportProgressCurrent(0);

      const updatedListInState: SeedanceTemplate[] = mode === 'overwrite' ? [] : [...templates];

      let processedCount = 0;
      for (const op of activeOps) {
        if (op.action === 'insert') {
          let docRef;
          try {
            docRef = await addDoc(collection(db, 'seedanceTemplates'), op.data);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, 'seedanceTemplates');
            throw err;
          }
          const newTpl = { id: docRef.id, ...op.data };
          updatedListInState.push(newTpl);
        } else if (op.action === 'update') {
          if (!op.id) continue;
          try {
            await setDoc(doc(db, 'seedanceTemplates', op.id), op.data);
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'seedanceTemplates');
            throw err;
          }
          const idx = updatedListInState.findIndex(t => t.id === op.id);
          if (idx !== -1) {
            updatedListInState[idx] = { id: op.id, ...op.data };
          } else {
            updatedListInState.push({ id: op.id, ...op.data });
          }
        }
        
        processedCount++;
        setImportProgressCurrent(processedCount);
      }

      setTemplates(updatedListInState);
      setImportProgressStage('completed');

      let msg = '';
      if (mode === 'overwrite') {
        msg = `تم استيراد ${activeOps.length} قالب بنجاح مع استبدال المكتبة بالكامل.`;
      } else if (mode === 'append') {
        msg = `تم إضافة ${activeOps.length} قالب جديد بنجاح إلى المكتبة.`;
      } else if (mode === 'upsert') {
        const updatedCount = activeOps.filter(o => o.action === 'update').length;
        const insertedCount = activeOps.filter(o => o.action === 'insert').length;
        msg = `اكتمل الاستيراد والتحديث: تم تحديث ${updatedCount} قالب وإضافة ${insertedCount} قالب جديد.`;
      } else if (mode === 'update_only') {
        msg = `اكتمل التحديث: تم تحديث ${activeOps.length} قالب متطابق بنجاح (وتم تجاهل القوالب غير الموجودة).`;
      }
      showSuccess(msg);

      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      console.error("Error importing templates:", err);
      showError(err.message || "حدث خطأ أثناء استيراد القوالب.");
      setImportProgressStage(null);
    } finally {
      setLoading(false);
      setTimeout(() => {
        setImportProgressStage(null);
        setImportProgressTotal(0);
        setImportProgressCurrent(0);
      }, 4000);
    }
  };

  const handleToggleSelectTemplate = (id: string) => {
    setSelectedTemplateIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    const allIds = filteredTemplates.map(t => t.id).filter(Boolean) as string[];
    const allSelected = allIds.length > 0 && allIds.every(id => selectedTemplateIds.includes(id));
    if (allSelected) {
      setSelectedTemplateIds(prev => prev.filter(id => !allIds.includes(id)));
    } else {
      setSelectedTemplateIds(prev => {
        const union = new Set([...prev, ...allIds]);
        return Array.from(union);
      });
    }
  };

  const handleBulkDelete = async () => {
    if (selectedTemplateIds.length === 0) return;
    setLoading(true);
    setBulkDeleteConfirm(false);
    try {
      await Promise.all(selectedTemplateIds.map(async (id) => {
        try {
          await deleteDoc(doc(db, 'seedanceTemplates', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `seedanceTemplates/${id}`);
          throw err;
        }
      }));
      setTemplates(prev => prev.filter(t => !t.id || !selectedTemplateIds.includes(t.id)));
      setSelectedTemplateIds([]);
      showSuccess(`تم حذف ${selectedTemplateIds.length} قوالب بنجاح.`);
    } catch (err: any) {
      console.error("Error bulk deleting templates:", err);
      showError("حدث خطأ أثناء الحذف الجماعي للقوالب.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8" dir="rtl">
      <div>
        <h1 className="text-3xl font-bold text-text-dark tracking-tight flex items-center gap-3">
          <ShieldAlert className="text-primary" size={32} />
          لوحة المشرف العام (Super Admin)
        </h1>
        <p className="text-text-light mt-2">إدارة قوالب وتوجيهات وصلاحيات عميل الذكاء الاصطناعي لـ Seedance 2.0</p>
      </div>

      {/* Notifications feedback */}
      {successMessage && (
        <motion.div 
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 bg-success-light border border-success text-success p-4 rounded-xl shadow-sm"
        >
          <CheckCircle className="text-success shrink-0" size={20} />
          <span className="text-sm font-medium">{successMessage}</span>
        </motion.div>
      )}

      {errorMessage && (
        <motion.div 
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 bg-danger-light border border-danger text-danger p-4 rounded-xl shadow-sm"
        >
          <AlertCircle className="text-danger shrink-0" size={20} />
          <span className="text-sm font-medium">{errorMessage}</span>
        </motion.div>
      )}

      {/* Tab Switcher */}
      <div className="flex border-b border-border-custom gap-2 mb-6 flex-wrap">
        <button
          onClick={() => { setActiveTab('legacy'); setEditingTemplate(null); }}
          className={`px-5 py-3 font-semibold text-sm transition-all duration-200 border-b-2 flex items-center gap-2 outline-none cursor-pointer ${
            activeTab === 'legacy'
              ? 'border-primary text-primary font-bold'
              : 'border-transparent text-text-light hover:text-text-dark'
          }`}
        >
          <Settings size={18} />
          إدارة القوالب اليدوية (Legacy)
        </button>
        <button
          onClick={() => { setActiveTab('agent'); setEditingTemplate(null); }}
          className={`px-5 py-3 font-semibold text-sm transition-all duration-200 border-b-2 flex items-center gap-2 outline-none cursor-pointer ${
            activeTab === 'agent'
              ? 'border-primary text-primary font-bold'
              : 'border-transparent text-text-light hover:text-text-dark'
          }`}
        >
          <Sparkles size={18} />
          عميل القوالب الذكي (Template Agent)
        </button>
        <button
          onClick={() => { setActiveTab('skills'); setEditingTemplate(null); }}
          className={`px-5 py-3 font-semibold text-sm transition-all duration-200 border-b-2 flex items-center gap-2 outline-none cursor-pointer ${
            activeTab === 'skills'
              ? 'border-primary text-primary font-bold'
              : 'border-transparent text-text-light hover:text-text-dark'
          }`}
        >
          <Wrench size={18} />
          إدارة مهارات وأدوات العميل
        </button>
        <button type="button" aria-pressed={activeTab === 'updates'}
          onClick={() => { setActiveTab('updates'); setEditingTemplate(null); }}
          className={`px-5 py-3 font-semibold text-sm border-b-2 cursor-pointer ${activeTab === 'updates' ? 'border-primary text-primary' : 'border-transparent text-text-light hover:text-text-dark'}`}>
          تحديثات التطبيق
        </button>
      </div>

      {activeTab === 'updates' && <Updates installed={{templates:templates.length,skills:skills.length,tools:tools.length}} />}


      {/* Legacy Templates Tab */}
      {activeTab === 'legacy' && !editingTemplate && (
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-border-custom">
          <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
            <h2 className="text-xl font-bold text-text-dark">إدارة القوالب يدويًا</h2>
            <div className="flex items-center gap-3">
              {resetConfirm ? (
                <div className="flex items-center gap-2 bg-warning-light border border-warning px-3 py-1.5 rounded-xl">
                  <span className="text-xs text-warning font-bold">حذف وتعيين الافتراضي؟</span>
                  <button
                    onClick={handleReset}
                    className="bg-warning hover:bg-warning-light text-white text-xs px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer"
                  >
                    نعم، متأكد
                  </button>
                  <button
                    onClick={() => setResetConfirm(false)}
                    className="bg-white border border-border-custom hover:bg-slate-50 text-text-light text-xs px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setResetConfirm(true)}
                  className="bg-warning-light border border-warning text-warning px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer hover:opacity-90"
                  title="إعادة تعيين القوالب الافتراضية الـ 16 من السحابة"
                >
                  <ShieldAlert size={16} />
                  إعادة تعيين القوالب الافتراضية
                </button>
              )}

              <button
                onClick={async () => {
                  setLoading(true);
                  try {
                    const res = await fetch('/api/seed-seedance25-templates', { method: 'POST' });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'فشل مزامنة قوالب Seedance 2.5');
                    await fetchTemplates();
                    showSuccess(`تمت مزامنة قوالب Seedance 2.5 بنجاح (${data.total} قالب: تمت إضافة ${data.inserted} وتحديث ${data.updated}).`);
                  } catch (err: any) {
                    showError(err.message || 'حدث خطأ أثناء مزامنة قوالب Seedance 2.5');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100 px-4 py-2 rounded-xl text-sm font-bold transition-colors flex items-center gap-2 cursor-pointer"
                title="مزامنة وتثبيت قوالب Seedance 2.5 الـ 26 كما هي بدون أي تعديل"
              >
                <Sparkles size={16} className="text-amber-600" />
                مزامنة قوالب Seedance 2.5 (26 قالب)
              </button>

              <button
                onClick={() => {
                  setIsAddingNew(true);
                  setEditingTemplate({
                    name: '', category: 'scrub', instruction: '', tags: [], status: 'published', active: true
                  });
                  setTemplateTagsInput('');
                }}
                className="bg-primary hover:bg-primary-hover text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Plus size={16} />
                إضافة قالب جديد
              </button>
            </div>
          </div>

          {/* Import/Export & Bulk Actions Panel */}
          <div className="bg-slate-50 rounded-xl p-4 border border-border-custom mb-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Export/Import Buttons */}
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={handleExportTemplates}
                  disabled={!!importProgressStage}
                  className="bg-white border border-border-custom hover:border-primary text-text-dark px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  title="تصدير جميع القوالب الحالية كملف CSV"
                >
                  <Download size={16} className="text-primary" />
                  تصدير القوالب (Export CSV)
                </button>

                <div className="relative">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    accept=".csv"
                    disabled={!!importProgressStage}
                    className="hidden"
                    id="import-file-input"
                  />
                  <label
                    htmlFor={importProgressStage ? undefined : "import-file-input"}
                    className="bg-white border border-border-custom hover:border-primary text-text-dark px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
                    style={importProgressStage ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
                  >
                    <Upload size={16} className="text-primary" />
                    {selectedFile ? selectedFile.name : "اختر ملف CSV لاستيراد القوالب (Import)"}
                  </label>
                </div>

                {selectedFile && !importProgressStage && (
                  <div className="flex flex-wrap items-center gap-2 bg-indigo-50 border border-indigo-100 px-3 py-2 rounded-xl">
                    <span className="text-xs text-indigo-700 font-bold">طريقة الاستيراد:</span>
                    <button
                      onClick={() => handleImportTemplates('append')}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
                      title="إضافة جميع القوالب من الملف كقوالب جديدة دون حذف الحالي"
                    >
                      إضافة كجديد (Merge)
                    </button>
                    <button
                      onClick={() => handleImportTemplates('upsert')}
                      className="bg-teal-600 hover:bg-teal-700 text-white text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
                      title="تحديث القوالب الموجودة بنفس الاسم وإضافة القوالب الجديدة"
                    >
                      تحديث ودمج (Update & Merge)
                    </button>
                    <button
                      onClick={() => handleImportTemplates('update_only')}
                      className="bg-amber-600 hover:bg-amber-700 text-white text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
                      title="تحديث القوالب الموجودة حاليًا فقط بنفس الاسم وتجاهل الباقي"
                    >
                      تحديث المتطابق فقط (Update Match Only)
                    </button>
                    {showOverwriteConfirm ? (
                      <div className="flex bg-danger-light rounded-lg p-1 border border-danger items-center gap-1.5">
                        <span className="text-[11px] text-danger font-bold px-1.5">سيتم استبدال جميع القوالب. متأكد؟</span>
                        <button
                          onClick={() => {
                            handleImportTemplates('overwrite');
                            setShowOverwriteConfirm(false);
                          }}
                          className="bg-danger hover:opacity-90 text-white px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                        >
                          نعم، استبدل الكل
                        </button>
                        <button
                          onClick={() => setShowOverwriteConfirm(false)}
                          className="bg-white border border-border-custom text-text-light px-2.5 py-1 rounded-lg text-xs font-medium transition-colors hover:bg-slate-50 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowOverwriteConfirm(true)}
                        className="bg-danger hover:opacity-90 text-white text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
                        title="حذف جميع القوالب الحالية في المكتبة واستبدالها بمحتوى الملف"
                      >
                        استبدال الكل (Overwrite)
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-text-light hover:text-text-dark text-xs font-semibold px-2"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            </div>

            {importProgressStage && (
              <div className="bg-white border border-border-custom p-4 rounded-xl shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Loader2 className="animate-spin text-primary" size={18} />
                    <span className="text-sm font-semibold text-text-dark">
                      {importProgressStage === 'deleting' && "جاري تهيئة قاعدة البيانات وحذف القوالب القديمة..."}
                      {importProgressStage === 'inserting' && "جاري استيراد وتثبيت القوالب الجديدة في المكتبة..."}
                      {importProgressStage === 'completed' && "اكتمل استيراد القوالب بنجاح!"}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-primary">
                    {importProgressTotal > 0 ? `${Math.round((importProgressCurrent / importProgressTotal) * 100)}%` : '0%'}
                  </span>
                </div>
                
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div 
                    className="bg-primary h-full rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${importProgressTotal > 0 ? (importProgressCurrent / importProgressTotal) * 100 : 0}%` }}
                  />
                </div>
                
                <div className="flex justify-between items-center text-xs text-text-light">
                  <span>
                    {importProgressStage === 'deleting' && `تم حذف: ${importProgressCurrent} من ${importProgressTotal}`}
                    {importProgressStage === 'inserting' && `تم استيراد: ${importProgressCurrent} من ${importProgressTotal}`}
                    {importProgressStage === 'completed' && `تم تحديث المكتبة بالكامل بنجاح!`}
                  </span>
                  <span className="font-semibold text-text-dark">
                    {importProgressCurrent} / {importProgressTotal}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Multiple Selection Filtering UI */}
          <div className="bg-slate-50 rounded-2xl p-5 border border-border-custom mb-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200/60 pb-3 flex-wrap gap-4">
              <div className="flex items-center gap-2">
                <Filter size={18} className="text-primary" />
                <h3 className="font-bold text-text-dark text-sm">تصفية متطورة للقوالب (تحديد متعدد)</h3>
                {(selectedCategories.length > 0 || selectedTags.length > 0 || statusFilter !== 'all' || activeFilter !== 'all') && (
                  <span className="text-xs bg-primary-light text-primary font-bold px-2.5 py-0.5 rounded-full">
                    نشط: {selectedCategories.length + selectedTags.length + (statusFilter !== 'all' ? 1 : 0) + (activeFilter !== 'all' ? 1 : 0)} معيار
                  </span>
                )}
              </div>
              {(selectedCategories.length > 0 || selectedTags.length > 0 || statusFilter !== 'all' || activeFilter !== 'all') && (
                <button
                  onClick={() => {
                    setSelectedCategories([]);
                    setSelectedTags([]);
                    setStatusFilter('all');
                    setActiveFilter('all');
                  }}
                  className="text-xs text-danger font-semibold hover:underline flex items-center gap-1 cursor-pointer bg-transparent border-none outline-none"
                >
                  <X size={14} />
                  إعادة تعيين كافة الفلاتر
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Model Group Selector (Omni Flash vs Seedance 2.5) */}
              <div className="space-y-2.5 md:col-span-2 border-b border-slate-200/60 pb-4">
                <label className="block text-xs font-bold text-text-dark">
                  مجموعة النموذج (Model Pipeline):
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'all', label: `الكل (${templates.length})` },
                    { id: 'omni', label: `Gemini Omni Flash 1.2 (${templates.filter(t => !isSeedance25Tpl(t)).length})` },
                    { id: 'seedance', label: `Seedance 2.5 (${templates.filter(t => isSeedance25Tpl(t)).length})` }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setGroupFilter(opt.id as any)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                        groupFilter === opt.id
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-white text-text-dark border-border-custom hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Product Categories Selector */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-text-dark">
                  فئات المنتجات:
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategories([])}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                      selectedCategories.length === 0
                        ? 'bg-primary text-white border-primary shadow-sm'
                        : 'bg-white text-text-light border-border-custom hover:bg-slate-50'
                    }`}
                  >
                    الكل (All)
                  </button>
                  {CATEGORIES.map(category => {
                    const isSelected = selectedCategories.includes(category.id);
                    return (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => {
                          setSelectedCategories(prev =>
                            isSelected
                              ? prev.filter(c => c !== category.id)
                              : [...prev, category.id]
                          );
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-primary text-white border-primary shadow-sm'
                            : 'bg-white text-text-dark border-border-custom hover:bg-slate-50'
                        }`}
                      >
                        {category.label}
                        {isSelected && <Check size={12} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic Tags Selector */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-text-dark">
                    العلامات والوسوم المتوفرة:
                  </label>
                  {selectedTags.length > 1 && (
                    <div className="flex items-center gap-1 bg-white border border-border-custom p-1 rounded-lg text-[10px]">
                      <button
                        type="button"
                        onClick={() => setTagMatchMode('any')}
                        className={`px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold ${
                          tagMatchMode === 'any' ? 'bg-primary text-white' : 'text-text-light'
                        }`}
                      >
                        أي منها (OR)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTagMatchMode('all')}
                        className={`px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold ${
                          tagMatchMode === 'all' ? 'bg-primary text-white' : 'text-text-light'
                        }`}
                      >
                        كلها معاً (AND)
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 max-h-[110px] overflow-y-auto p-1.5 border border-dashed border-slate-200 rounded-xl bg-white/50">
                  {allAvailableTags.length === 0 ? (
                    <span className="text-xs text-text-light p-2 italic">لا تتوفر أي وسوم حالياً في القوالب.</span>
                  ) : (
                    allAvailableTags.map(tag => {
                      const isSelected = selectedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setSelectedTags(prev =>
                              isSelected
                                ? prev.filter(t => t !== tag)
                                : [...prev, tag]
                            );
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all border flex items-center gap-1 cursor-pointer ${
                            isSelected
                              ? 'bg-primary/10 text-primary border-primary font-bold'
                              : 'bg-white text-text-light border-border-custom hover:border-slate-300'
                          }`}
                        >
                          <Tag size={10} className={isSelected ? 'text-primary' : 'text-slate-400'} />
                          {tag}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Status and Activation Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200/60">
              {/* Status Filter */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-text-dark">
                  حالة النشر:
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'all', label: 'الكل (All)' },
                    { id: 'published', label: 'منشور فقط (Published)' },
                    { id: 'draft', label: 'مسودة فقط (Draft)' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatusFilter(opt.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                        statusFilter === opt.id
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-white text-text-dark border-border-custom hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Active/Deactivated Filter */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-text-dark">
                  حالة التفعيل:
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'all', label: 'الكل (All)' },
                    { id: 'active', label: 'نشط فقط (Active)' },
                    { id: 'deactivated', label: 'معطل فقط (Deactivated)' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setActiveFilter(opt.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                        activeFilter === opt.id
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-white text-text-dark border-border-custom hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {/* Search & Sort Controls */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-200/60">
              <div className="md:col-span-2 relative">
                <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث برمز القالب (SD25-07) أو الاسم أو محتوى المطالبة..."
                  className="w-full pr-10 pl-4 py-2.5 bg-white border border-border-custom rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none"
                />
              </div>
              <div className="flex items-center gap-2 bg-white border border-border-custom rounded-xl px-3 py-2">
                <span className="text-xs font-bold text-text-light shrink-0">ترتيب حسب:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="text-xs font-bold text-text-dark bg-transparent outline-none w-full cursor-pointer"
                >
                  <option value="default">الترتيب الافتراضي</option>
                  <option value="usage_desc">الأكثر استخداماً في الإنتاج</option>
                  <option value="rating_desc">الأعلى تقييماً (الصور والفيديو ★)</option>
                  <option value="updated_desc">الأحدث تعديلاً</option>
                </select>
              </div>
            </div>
          </div>

          {/* Standardized Roadmap Future Features Bar (RM-04 & RM-05) */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-6 grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex items-start justify-between gap-3 opacity-85">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-slate-100 text-slate-500 mt-0.5">
                  <Lock size={16} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-800">فحص الجودة متعدد الوسائط (Multimodal Quality Audit)</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                      قريباً — خارطة الطريق (RM-04)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    فحص آلي للصور الافتتاحية والفيديوهات المولدة مقابل شروط القالب (التوقيت، ثبات العبوة، والملمس).
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-[11px] font-bold cursor-not-allowed shrink-0 border border-slate-200"
              >
                ميزة مستقبلية
              </button>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex items-start justify-between gap-3 opacity-85">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-slate-100 text-slate-500 mt-0.5">
                  <Lock size={16} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-800">التحسين التفاعلي للقوالب بناءً على التقييمات (Feedback Optimization)</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                      قريباً — خارطة الطريق (RM-05)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    تحسين تكراري تفاعلي مع وكيل القوالب باستخدام تقييمات الصور والفيديوهات والتعليقات المخزنة وسجل الإصدارات.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-[11px] font-bold cursor-not-allowed shrink-0 border border-slate-200"
              >
                ميزة مستقبلية
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-6 mb-4">
            <div className="flex items-center gap-3 flex-wrap">
              {/* Bulk Selection Control */}
              <button
                onClick={handleToggleSelectAll}
                className="bg-white border border-border-custom hover:bg-slate-50 text-text-dark px-3.5 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={filteredTemplates.length > 0 && filteredTemplates.map(t => t.id).filter(Boolean).every(id => selectedTemplateIds.includes(id))}
                  onChange={() => {}}
                  className="rounded text-primary focus:ring-primary h-4 w-4 border-slate-300 pointer-events-none"
                />
                <span>
                  تحديد الكل {filteredTemplates.length < templates.length ? `للمصفاة (${filteredTemplates.length})` : `(${templates.length})`}
                </span>
              </button>

              {selectedTemplateIds.length > 0 && (
                <>
                  <button
                    onClick={() => {
                      const firstSelectedTpl = templates.find(t => t.id && selectedTemplateIds.includes(t.id));
                      navigate('/bulk-create', {
                        state: {
                          mode: 'template-first',
                          preselectedTemplateIds: selectedTemplateIds,
                          videoModel: firstSelectedTpl && isSeedance25Tpl(firstSelectedTpl) ? 'seedance-2.5' : 'gemini-omni-1.2-flash'
                        }
                      });
                    }}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-all shadow-sm flex items-center gap-2 cursor-pointer"
                  >
                    <Play size={15} className="fill-white" />
                    <span>تشغيل / اختبار القوالب المحددة في حملة ({selectedTemplateIds.length})</span>
                  </button>

                  {bulkDeleteConfirm ? (
                    <div className="flex items-center gap-2 bg-danger-light border border-danger px-3 py-1.5 rounded-xl">
                      <span className="text-xs text-danger font-bold">تأكيد حذف {selectedTemplateIds.length} قوالب؟</span>
                      <button
                        onClick={handleBulkDelete}
                        className="bg-danger hover:opacity-95 text-white text-xs px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer"
                      >
                        نعم، احذف المحدد
                      </button>
                      <button
                        onClick={() => setBulkDeleteConfirm(false)}
                        className="bg-white border border-border-custom hover:bg-slate-50 text-text-light text-xs px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setBulkDeleteConfirm(true)}
                      className="bg-danger-light border border-danger text-danger hover:bg-danger hover:text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Trash2 size={16} />
                      حذف المحدد ({selectedTemplateIds.length})
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredTemplates.length === 0 ? (
                <div className="text-center py-12 bg-slate-50 border border-dashed border-slate-200 rounded-xl">
                  <AlertCircle size={32} className="text-slate-400 mx-auto mb-3" />
                  <p className="text-text-dark font-semibold">لم يتم العثور على أي قوالب تطابق معايير التصفية المحددة.</p>
                  <p className="text-xs text-text-light mt-1">يرجى تعديل خيارات التصفية أو إعادة تعيين كافة الفلاتر.</p>
                </div>
              ) : (
                filteredTemplates.map(template => {
                  const meta = parseTemplateMetadata(template);
                  const isPreviewExpanded = expandedCardPreviewId === template.id;
                  const versionCount = (template.versionHistory?.length || 0);

                  return (
                    <div key={template.id} className="border border-border-custom rounded-xl p-5 hover:border-primary-light transition-colors bg-slate-50 flex items-start gap-4">
                      {/* Select Checkbox */}
                      {template.id && (
                        <div className="pt-1.5 flex-shrink-0">
                          <input
                            type="checkbox"
                            checked={selectedTemplateIds.includes(template.id)}
                            onChange={() => handleToggleSelectTemplate(template.id!)}
                            className="rounded text-primary focus:ring-primary h-5 w-5 border-slate-300 cursor-pointer transition-all"
                          />
                        </div>
                      )}

                      <div className="flex-1 flex flex-col gap-3">
                        <div className="flex justify-between items-start flex-wrap gap-4">
                          <div className="flex-1 min-w-[280px]">
                            <div className="flex items-center gap-2 mb-2 flex-wrap">
                              <span className="font-mono text-xs font-bold bg-slate-900 text-white px-2.5 py-0.5 rounded-md">
                                {meta.templateCode}
                              </span>
                              <span className="text-xs font-bold text-primary bg-primary-light px-2 py-0.5 rounded-md">
                                {CATEGORIES.find(c => c.id === normalizeCategory(template.category))?.label || template.category}
                              </span>
                              <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                                isSeedance25Tpl(template)
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : 'bg-purple-100 text-purple-700 border border-purple-200'
                              }`}>
                                {isSeedance25Tpl(template) ? 'Seedance 2.5' : 'Gemini Omni Flash 1.2'}
                              </span>
                              <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 flex items-center gap-1">
                                <Clock size={12} className="text-emerald-600" />
                                {meta.targetDurationSec}s
                              </span>
                              <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 flex items-center gap-1">
                                <Film size={12} className="text-slate-500" />
                                {meta.shotCount} لقطات
                              </span>
                              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-slate-200 text-slate-800">
                                v{template.version || 1}
                              </span>
                              {template.active !== false ? (
                                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-green-50 text-green-700 border border-green-200">
                                  نشط
                                </span>
                              ) : (
                                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                                  معطل
                                </span>
                              )}

                              {/* Usage & Separate Image/Video Ratings Telemetry Badges */}
                              <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                                الاستخدام: {template.usageCount || 0}
                              </span>
                              {typeof template.imageAvgRating === 'number' && (
                                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 flex items-center gap-1" title="متوسط تقييم الصورة الافتتاحية (T=0)">
                                  <Star size={11} className="fill-amber-400 text-amber-400" />
                                  صورة: {template.imageAvgRating}
                                </span>
                              )}
                              {typeof template.videoAvgRating === 'number' && (
                                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 flex items-center gap-1" title="متوسط تقييم الفيديو">
                                  <Star size={11} className="fill-amber-400 text-amber-400" />
                                  فيديو: {template.videoAvgRating}
                                </span>
                              )}
                            </div>

                            <h3 className="font-bold text-text-dark text-lg mb-1">{template.name}</h3>
                            <p className="text-sm text-text-light line-clamp-2 max-w-3xl">
                              {template.instruction}
                            </p>

                            {/* Required Variables & Tags */}
                            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                              {meta.requiredVariables.slice(0, 6).map((v, idx) => (
                                <span key={idx} className="font-mono text-[10px] font-semibold bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded">
                                  {v}
                                </span>
                              ))}
                              {template.tags && template.tags.map((tag, tIdx) => (
                                <span key={tIdx} className="text-[11px] font-semibold text-slate-600 bg-slate-200/60 border border-slate-300/20 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                  <Tag size={10} className="text-slate-500" />
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {template.id && (
                              <button
                                onClick={() =>
                                  navigate('/bulk-create', {
                                    state: {
                                      mode: 'template-first',
                                      preselectedTemplateIds: [template.id],
                                      videoModel: isSeedance25Tpl(template) ? 'seedance-2.5' : 'gemini-omni-1.2-flash'
                                    }
                                  })
                                }
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                                title="تشغيل أو اختبار هذا القالب على منتجات مختارة في صفحة الإنتاج"
                              >
                                <Play size={13} className="fill-white" />
                                تشغيل / اختبار
                              </button>
                            )}

                            <button
                              onClick={() => setExpandedCardPreviewId(isPreviewExpanded ? null : (template.id || null))}
                              className="bg-white border border-border-custom hover:bg-slate-100 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <span>معاينة</span>
                              {isPreviewExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>

                            <button
                              onClick={() => setHistoryModalTemplate(template)}
                              className="bg-white border border-border-custom hover:bg-slate-100 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                              title="عرض سجل الإصدارات واستعادة نسخة سابقة"
                            >
                              <History size={14} className="text-primary" />
                              <span>السجل ({versionCount})</span>
                            </button>

                            <button
                              onClick={() => handleToggleActive(template)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
                                template.active !== false
                                  ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              {template.active !== false ? <X size={14} /> : <Check size={14} />}
                              {template.active !== false ? 'تعطيل' : 'تفعيل'}
                            </button>

                            <button
                              onClick={() => {
                                setIsAddingNew(false);
                                setEditingTemplate(template);
                                setTemplateTagsInput((template.tags || []).join(', '));
                              }}
                              className="bg-white border border-border-custom hover:bg-slate-50 text-text-light px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                              <Edit2 size={14} />
                              تعديل
                            </button>

                            <button
                              onClick={() => {
                                setFixingTemplate(template);
                                setFixingModalOpen(true);
                                setFixingMessages([{
                                  role: 'model',
                                  text: `أهلاً بك! أنا مساعد إصلاح القوالب الذكي. يمكنني مراجعة وتعديل وتصحيح قالب **"${template.name}"** مع حفظ النسخة السابقة تلقائياً في سجل الإصدارات. كيف ترغب في بدء الإصلاح؟`
                                }]);
                                setProposedText(null);
                                setProposedExplanation(null);
                                setFixingIssues([]);
                              }}
                              className="bg-primary/5 hover:bg-primary/10 border border-primary/20 hover:border-primary/40 text-primary px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                              <Sparkles size={14} />
                              إصلاح ذكي
                            </button>

                            {deleteConfirmId === template.id ? (
                              <div className="flex bg-danger-light rounded-lg p-1 border border-danger items-center justify-between min-w-[130px]">
                                <span className="text-xs text-danger font-bold px-2">تأكيد؟</span>
                                <div className="flex gap-1">
                                  <button
                                    onClick={() => template.id && handleDelete(template.id)}
                                    className="bg-danger hover:opacity-90 text-white px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer"
                                  >
                                    نعم
                                  </button>
                                  <button
                                    onClick={() => setDeleteConfirmId(null)}
                                    className="bg-white border border-border-custom text-text-light px-2 py-1 rounded text-xs font-medium transition-colors hover:bg-slate-50 cursor-pointer"
                                  >
                                    لا
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                onClick={() => template.id && setDeleteConfirmId(template.id)}
                                className="bg-white border border-danger text-danger px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer hover:bg-danger-light"
                              >
                                <Trash2 size={14} />
                                حذف
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Expandable Separated Image Prompt & Video Prompt Preview */}
                        {isPreviewExpanded && (
                          <div className="mt-2 p-4 rounded-xl bg-slate-900 text-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-4" dir="ltr">
                            <div className="space-y-1.5">
                              <span className="text-xs font-bold text-emerald-400 block">
                                IMAGE PROMPT (Opening Frame T=0):
                              </span>
                              <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap bg-slate-950/70 p-3 rounded-lg border border-slate-800 max-h-56 overflow-y-auto">
                                {meta.parsedImagePrompt}
                              </pre>
                            </div>
                            <div className="space-y-1.5">
                              <span className="text-xs font-bold text-amber-400 block">
                                VIDEO PROMPT ({meta.targetDurationSec}s • {meta.shotCount} Shots):
                              </span>
                              <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap bg-slate-950/70 p-3 rounded-lg border border-slate-800 max-h-56 overflow-y-auto">
                                {meta.parsedVideoPrompt}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Conversational AI Agent Tab */}
      {activeTab === 'agent' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Sidebar Guidelines */}
          <div className="lg:col-span-1 bg-white p-5 rounded-2xl border border-border-custom shadow-sm space-y-4">
            <h3 className="font-bold text-text-dark text-md flex items-center gap-2 border-b border-border-custom pb-3">
              <BookOpen size={18} className="text-primary" />
              المهارات النشطة حاليًا
            </h3>
            <div className="space-y-3">
              {skills.filter(s => s.enabled).map(skill => (
                <div key={skill.id} className="p-3 bg-slate-50 rounded-xl border border-border-custom">
                  <div className="font-bold text-xs text-primary mb-1 flex items-center gap-1">
                    <Sparkles size={12} />
                    {skill.name}
                  </div>
                  <p className="text-xs text-text-light line-clamp-3">{skill.description}</p>
                </div>
              ))}
              {skills.filter(s => s.enabled).length === 0 && (
                <div className="text-xs text-text-light text-center py-4 bg-slate-50 rounded-xl border border-dashed border-border-custom">
                  لا توجد مهارات مفعلة. يرجى تفعيل مهارة من تبويب إدارة المهارات.
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-border-custom">
              <h4 className="font-semibold text-xs text-text-dark mb-2 flex items-center gap-1">
                <Terminal size={14} className="text-text-light" />
                تلميحات وسيناريوهات سريعة:
              </h4>
              <div className="space-y-2 text-xs">
                <button
                  onClick={() => handleSendAgentMessage("أريد جرد جودة جميع القوالب الحالية وتحليل الالتزام بتواقيت الـ 8 ثواني.")}
                  className="w-full text-right p-2 hover:bg-primary-light hover:text-primary rounded-lg transition-colors border border-border-custom text-text-light font-medium block cursor-pointer"
                >
                  🔍 تحليل ومراجعة جودة كل القوالب
                </button>
                <button
                  onClick={() => handleSendAgentMessage("أنشئ قالب سنفرة (scrub) إبداعي جديد يتبع المعيار بدقة.")}
                  className="w-full text-right p-2 hover:bg-primary-light hover:text-primary rounded-lg transition-colors border border-border-custom text-text-light font-medium block cursor-pointer"
                >
                  ✨ إنشاء قالب سنفرة (Scrub) جديد
                </button>
                <button
                  onClick={() => handleSendAgentMessage("أصلح أي نقص في الأقواس لقالب زيت الحلاقة.")}
                  className="w-full text-right p-2 hover:bg-primary-light hover:text-primary rounded-lg transition-colors border border-border-custom text-text-light font-medium block cursor-pointer"
                >
                  🛠️ إصلاح أقواس قوالب زيت الحلاقة
                </button>
              </div>
            </div>
          </div>

          {/* Chat Interface */}
          <div className="lg:col-span-3 bg-white rounded-2xl border border-border-custom shadow-sm flex flex-col h-[650px] overflow-hidden">
            {/* Header */}
            <div className="p-4 border-b border-border-custom bg-slate-50 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-primary-light rounded-xl text-primary">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-text-dark">عميل قوالب Seedance الذكي</h3>
                  <p className="text-xs text-text-light">متخصص في هندسة وتطوير وإصلاح قوالب المنتجات</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-success animate-pulse"></span>
                <span className="text-xs text-text-light font-semibold">متصل ونشط</span>
              </div>
            </div>

            {/* Messages body */}
            <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-slate-50/50">
              {hasApiKey === false && (
                <div className="p-5 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col items-center text-center space-y-3 mb-4">
                  <div className="p-3 bg-amber-100 text-amber-800 rounded-full">
                    <ShieldAlert size={28} />
                  </div>
                  <h4 className="font-bold text-amber-900 text-base">مفتاح Gemini API غير مهيأ بعد</h4>
                  <p className="text-xs text-amber-800 max-w-md leading-relaxed">
                    من أجل تمكين عميل القوالب الذكي (Template Agent) من العمل وإجراء المحادثات وصياغة القوالب، يرجى حفظ مفتاح API الخاص بك أولاً في الإعدادات.
                  </p>
                  <button
                    onClick={() => navigate('/settings')}
                    className="mt-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition-all shadow-sm cursor-pointer"
                  >
                    ⚙️ الذهاب لصفحة الإعدادات لحفظ المفتاح
                  </button>
                </div>
              )}

              {chatMessages.length === 0 && (
                <div className="flex flex-col items-center justify-center h-full text-center space-y-3">
                  <div className="p-4 bg-primary-light rounded-full text-primary">
                    <Sparkles size={36} />
                  </div>
                  <h4 className="font-bold text-text-dark text-lg">أهلاً بك في نظام القوالب العميل الذكي!</h4>
                  <p className="text-sm text-text-light max-w-md">
                    أنا عميل ذكاء اصطناعي حقيقي مزود بأدوات حية ومهارات متقدمة. يمكنني جرد القوالب، تطوير أفكار جديدة، تصحيح الأخطاء في التواقيت أو الأقواس، وحفظ التعديلات فورًا في السحاب.
                  </p>
                  <p className="text-xs text-text-light bg-white border border-border-custom p-3 rounded-xl max-w-sm">
                    💡 جرب أن تطلب: "أنشئ قالب جديد لزيت الحلاقة باسم 'سيناريو المحيط والنعناع' مع مراعاة قواعد السنفرة والـ 8 ثواني"
                  </p>
                </div>
              )}

              {chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.role === 'user' ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl p-4 shadow-sm text-sm whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-slate-200 text-text-dark border border-slate-300'
                        : 'bg-primary text-white font-medium shadow-indigo-100'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}

              {chatLoading && (
                <div className="flex justify-end">
                  <div className="bg-primary-light text-primary rounded-2xl p-4 shadow-sm border border-primary/20 text-sm flex items-center gap-3">
                    <div className="flex gap-1">
                      <span className="h-2 w-2 bg-primary rounded-full animate-bounce"></span>
                      <span className="h-2 w-2 bg-primary rounded-full animate-bounce [animation-delay:0.2s]"></span>
                      <span className="h-2 w-2 bg-primary rounded-full animate-bounce [animation-delay:0.4s]"></span>
                    </div>
                    <span>العميل يقوم بتحليل وتجربة الأدوات للتنفيذ...</span>
                  </div>
                </div>
              )}
            </div>

            {/* Expandable Execution Logs */}
            {agentLogs.length > 0 && (
              <div className="border-t border-border-custom bg-slate-100">
                <button
                  onClick={() => setShowLogs(!showLogs)}
                  className="w-full text-right px-4 py-2 text-xs font-semibold text-text-light hover:text-text-dark transition-colors flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Activity size={14} className="text-primary animate-pulse" />
                    تفاصيل عمل العميل البرمجي (Agent Execution Logs)
                  </span>
                  <span>{showLogs ? 'إخفاء ▲' : 'إظهار تفاصيل الأدوات المفعّلة ▼'}</span>
                </button>
                {showLogs && (
                  <div className="p-4 bg-slate-900 text-slate-300 font-mono text-[11px] max-h-[150px] overflow-y-auto space-y-1 scrollbar-thin">
                    {agentLogs.map((log, lidx) => (
                      <div key={lidx} className="flex gap-2">
                        <span className="text-primary shrink-0">&gt;</span>
                        <span>{log}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Input field */}
            <div className="p-4 border-t border-border-custom bg-white">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendAgentMessage();
                }}
                className="flex gap-3"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="اطلب من العميل إنجاز مهمة، مثلاً: 'أصلح قوالب زيت الحلاقة'..."
                  disabled={chatLoading}
                  className="flex-1 px-4 py-3 border border-border-custom rounded-xl outline-none focus:ring-2 focus:ring-primary focus:border-primary text-sm disabled:bg-slate-50"
                />
                <button
                  type="submit"
                  disabled={chatLoading || !chatInput.trim()}
                  className="bg-primary hover:bg-primary-hover text-white p-3 rounded-xl transition-colors shrink-0 flex items-center justify-center disabled:opacity-50 cursor-pointer"
                >
                  <Send size={18} />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Skills & Tools Tab */}
      {activeTab === 'skills' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Skills Panel */}
            <div className="bg-white p-6 rounded-2xl border border-border-custom shadow-sm space-y-6">
              <div className="flex justify-between items-center border-b border-border-custom pb-4">
                <div className="flex items-center gap-2">
                  <BookOpen className="text-primary" size={22} />
                  <h3 className="font-bold text-text-dark text-lg">مهارات العميل (Agent Skills)</h3>
                </div>
                <button
                  onClick={() => {
                    setIsAddingNewSkill(true);
                    setEditingSkill({
                      id: '',
                      name: '',
                      description: '',
                      instructions: '',
                      enabled: true,
                      associatedModel: 'universal'
                    });
                  }}
                  className="bg-primary hover:bg-primary-hover text-white text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus size={14} />
                  إضافة مهارة
                </button>
              </div>

              <div className="space-y-4">
                {skills.map(skill => (
                  <div key={skill.id} className="p-4 bg-slate-50 rounded-xl border border-border-custom flex flex-col justify-between gap-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-text-dark text-md">{skill.name}</h4>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            skill.associatedModel === 'seedance-2.0' || skill.associatedModel === 'seedance-2.5'
                              ? 'bg-amber-100 text-amber-700 border border-amber-200'
                              : skill.associatedModel === 'gemini-omni-1.2-flash' || skill.associatedModel === 'gemini-omni-flash-preview'
                                ? 'bg-purple-100 text-purple-700 border border-purple-200'
                                : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                          }`}>
                            {skill.associatedModel === 'seedance-2.0' || skill.associatedModel === 'seedance-2.5'
                              ? 'Seedance 2.5'
                              : skill.associatedModel === 'gemini-omni-1.2-flash' || skill.associatedModel === 'gemini-omni-flash-preview'
                                ? 'Omni Flash 1.2'
                                : 'شامل (Universal)'}
                          </span>
                        </div>
                        <p className="text-xs text-text-light mt-1">{skill.description}</p>
                      </div>
                      <button
                        onClick={() => toggleSkill(skill.id, skill.enabled)}
                        className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-all ${
                          skill.enabled 
                            ? 'bg-success-light text-success border border-success' 
                            : 'bg-slate-200 text-text-light border border-slate-300'
                        }`}
                      >
                        {skill.enabled ? 'مفعّلة' : 'معطّلة'}
                      </button>
                    </div>

                    <div className="flex justify-between items-center pt-2 border-t border-dashed border-border-custom">
                      <button
                        onClick={() => {
                          setIsAddingNewSkill(false);
                          setEditingSkill(skill);
                        }}
                        className="text-xs text-primary font-bold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Edit2 size={12} />
                        تعديل توجيهات المهارة ورؤية التفاصيل
                      </button>
                      {deleteConfirmSkillId === skill.id ? (
                        <div className="flex bg-danger-light rounded-lg p-1 border border-danger items-center justify-between min-w-[120px]">
                          <span className="text-[10px] text-danger font-bold px-1.5">تأكيد؟</span>
                          <div className="flex gap-1">
                            <button 
                              onClick={() => skill.id && handleDeleteSkill(skill.id)}
                              className="bg-danger hover:opacity-90 text-white px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer"
                            >
                              نعم
                            </button>
                            <button 
                              onClick={() => setDeleteConfirmSkillId(null)}
                              className="bg-white border border-border-custom text-text-light px-2 py-0.5 rounded text-[10px] font-medium transition-colors hover:bg-slate-50 cursor-pointer"
                            >
                              لا
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setDeleteConfirmSkillId(skill.id)}
                          className="text-xs text-danger font-bold flex items-center gap-1 hover:underline hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 size={12} />
                          حذف
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Tools Panel */}
            <div className="bg-white p-6 rounded-2xl border border-border-custom shadow-sm space-y-6">
              <div className="flex justify-between items-center border-b border-border-custom pb-4">
                <div className="flex items-center gap-2">
                  <Wrench className="text-primary" size={22} />
                  <h3 className="font-bold text-text-dark text-lg">أدوات استدعاء الوظائف (Agent Tools)</h3>
                </div>
              </div>

              <div className="space-y-4">
                {tools.map(tool => (
                  <div key={tool.id} className="p-4 bg-slate-50 rounded-xl border border-border-custom flex justify-between items-center">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs bg-slate-200 text-text-dark px-2 py-0.5 rounded">
                          {tool.name}()
                        </span>
                      </div>
                      <p className="text-xs text-text-light mt-1 max-w-sm">{tool.description}</p>
                    </div>
                    <button
                      onClick={() => toggleTool(tool.id, tool.enabled)}
                      className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-all ${
                        tool.enabled 
                          ? 'bg-success-light text-success border border-success' 
                          : 'bg-slate-200 text-text-light border border-slate-300'
                      }`}
                    >
                      {tool.enabled ? 'مفعّلة' : 'معطّلة'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Skill Edit Modal */}
          {editingSkill && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto"
            >
              <motion.div
                initial={{ y: 20 }}
                animate={{ y: 0 }}
                className="bg-white rounded-2xl p-6 shadow-xl max-w-3xl w-full border border-border-custom max-h-[90vh] overflow-y-auto"
              >
                <div className="flex justify-between items-center border-b border-border-custom pb-4 mb-4">
                  <h3 className="font-bold text-lg text-text-dark flex items-center gap-2">
                    <BookOpen className="text-primary" />
                    تعديل توجيهات المهارة: {editingSkill.name}
                  </h3>
                  <button
                    onClick={() => setEditingSkill(null)}
                    className="text-text-light hover:text-text-dark transition-colors cursor-pointer"
                  >
                    <X size={24} />
                  </button>
                </div>

                <form onSubmit={handleSaveSkill} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-text-dark mb-2">اسم المهارة</label>
                      <input
                        type="text"
                        required
                        value={editingSkill.name}
                        onChange={(e) => setEditingSkill({ ...editingSkill, name: e.target.value })}
                        className="w-full px-4 py-2 border border-border-custom rounded-xl outline-none focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-dark mb-2">النموذج المتوافق (Associated Model)</label>
                      <select
                        value={editingSkill.associatedModel || 'universal'}
                        onChange={(e) => setEditingSkill({ ...editingSkill, associatedModel: e.target.value })}
                        className="w-full px-4 py-2 border border-border-custom rounded-xl outline-none focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                      >
                        <option value="universal">شامل لكافة النماذج (Universal)</option>
                        <option value="seedance-2.5">Seedance 2.5 (Fal AI)</option>
                        <option value="gemini-omni-1.2-flash">Gemini Omni Flash 1.2 (Google)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-text-dark mb-2">وصف المهارة</label>
                    <input
                      type="text"
                      required
                      value={editingSkill.description}
                      onChange={(e) => setEditingSkill({ ...editingSkill, description: e.target.value })}
                      className="w-full px-4 py-2 border border-border-custom rounded-xl outline-none focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-text-dark mb-2">
                      توجيهات المهارة للنموذج (Markdown Instructions)
                    </label>
                    <textarea
                      required
                      rows={12}
                      value={editingSkill.instructions}
                      onChange={(e) => setEditingSkill({ ...editingSkill, instructions: e.target.value })}
                      className="w-full px-4 py-3 border border-border-custom rounded-xl outline-none focus:ring-2 focus:ring-primary focus:border-primary text-sm font-mono"
                      dir="ltr"
                    />
                  </div>

                  <div className="flex justify-end gap-3 pt-4 border-t border-border-custom">
                    <button
                      type="button"
                      onClick={() => setEditingSkill(null)}
                      className="px-6 py-2 border border-border-custom text-text-light rounded-xl font-medium hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="bg-primary hover:bg-primary-hover text-white px-6 py-2 rounded-xl font-medium transition-colors cursor-pointer"
                    >
                      حفظ التغييرات
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          )}
        </div>
      )}

      {/* Editing / Adding legacy template Modal */}
      {editingTemplate && activeTab === 'legacy' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-2xl p-6 shadow-sm border border-border-custom"
        >
          <div className="flex justify-between items-center mb-6 border-b border-border-custom pb-4">
            <h2 className="text-xl font-bold text-text-dark">
              {isAddingNew ? 'إضافة قالب جديد' : 'تعديل القالب'}
            </h2>
            <button
              onClick={() => setEditingTemplate(null)}
              className="text-text-light hover:text-text-dark transition-colors cursor-pointer"
            >
              <X size={24} />
            </button>
          </div>

          <form onSubmit={handleSave} className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-6">
              <div>
                <label className="block text-sm font-medium text-text-dark mb-2">اسم القالب</label>
                <input
                  type="text"
                  required
                  value={editingTemplate.name}
                  onChange={(e) => setEditingTemplate({...editingTemplate, name: e.target.value})}
                  className="w-full px-4 py-2 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm"
                  placeholder="مثال: سنفرة منعشة 2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-text-dark mb-2">فئة المنتج</label>
                <select
                  value={editingTemplate.category}
                  onChange={(e) => setEditingTemplate({...editingTemplate, category: e.target.value})}
                  className="w-full px-4 py-2 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm"
                >
                  {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-text-dark mb-2">مجموعة النموذج المتوافقة</label>
                <select
                  value={editingTemplate.group || 'universal'}
                  onChange={(e) => setEditingTemplate({...editingTemplate, group: e.target.value as any})}
                  className="w-full px-4 py-2 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm"
                >
                  <option value="universal">شامل (Universal)</option>
                  <option value="seedance">Seedance 2.5 (Fal AI)</option>
                  <option value="omni">Gemini Omni Flash 1.2 (Google)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-text-dark mb-2">العلامات والوسوم (مفصولة بفاصلة)</label>
                <input
                  type="text"
                  value={templateTagsInput}
                  onChange={(e) => setTemplateTagsInput(e.target.value)}
                  className="w-full px-4 py-2 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm"
                  placeholder="مثال: مسبح, روتين, دش"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-text-dark mb-2">حالة النشر</label>
                <select
                  value={editingTemplate.status || 'published'}
                  onChange={(e) => setEditingTemplate({...editingTemplate, status: e.target.value as any})}
                  className="w-full px-4 py-2 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm text-text-dark font-medium"
                >
                  <option value="published">منشور (Published)</option>
                  <option value="draft">مسودة (Draft)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-text-dark mb-2">
                توجيهات القالب (Instruction Template)
              </label>
              <p className="text-xs text-text-light mb-3">
                يفضل استخدام الصيغة التالية مع تبديل [PRODUCT_NAME]. هذا النص سيوجه نموذج الذكاء الاصطناعي بدقة.
              </p>
              <textarea
                required
                value={editingTemplate.instruction}
                onChange={(e) => setEditingTemplate({...editingTemplate, instruction: e.target.value})}
                className="w-full px-4 py-3 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm font-mono"
                rows={15}
                dir="ltr"
                placeholder="1. Construct the Image Prompt exactly as follows..."
              />
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingTemplate(null)}
                className="px-6 py-2 border border-border-custom text-text-light rounded-xl font-medium hover:bg-slate-50 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="bg-primary hover:bg-primary-hover text-white px-6 py-2 rounded-xl font-medium transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Save size={18} />
                حفظ القالب
              </button>
            </div>
          </form>
        </motion.div>
      )}

      {/* Template Fixing Agent Modal */}
      {fixingModalOpen && fixingTemplate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl shadow-2xl border border-slate-200/80 w-full max-w-7xl h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="bg-slate-50 border-b border-slate-100 px-6 py-4 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-primary/10 text-primary rounded-xl">
                  <Sparkles size={22} className="animate-pulse" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">مساعد إصلاح القوالب الذكي (AI Smart Fixer)</h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-xs text-slate-500">القالب النشط:</span>
                    <span className="text-xs font-bold text-slate-700 bg-slate-200/60 px-2 py-0.5 rounded-md">{fixingTemplate.name}</span>
                    <span className="text-xs font-bold text-primary bg-primary-light px-2 py-0.5 rounded-md">
                      {CATEGORIES.find(c => c.id === normalizeCategory(fixingTemplate.category))?.label || fixingTemplate.category}
                    </span>
                    <span className="text-xs font-bold bg-purple-100 text-purple-700 px-2 py-0.5 rounded-md">
                      {fixingTemplate.group === 'seedance' ? 'Seedance 2.5' : fixingTemplate.group === 'omni' ? 'Gemini Omni Flash 1.2' : 'شامل'}
                    </span>
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  setFixingModalOpen(false);
                  setFixingTemplate(null);
                  setProposedText(null);
                  setProposedExplanation(null);
                  setFixingIssues([]);
                }}
                className="p-1.5 rounded-xl hover:bg-slate-200/50 text-slate-400 hover:text-slate-600 transition-all cursor-pointer"
              >
                <X size={22} />
              </button>
            </div>

            {/* Modal Body Container */}
            <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              
              {/* Right Column: Original/Proposed Text and Diff View */}
              <div className="lg:col-span-7 border-l border-slate-100 bg-slate-50/50 p-6 overflow-y-auto flex flex-col gap-6">
                
                {/* original instruction preview if no proposed instruction exists */}
                {!proposedText ? (
                  <div className="flex-1 flex flex-col min-h-[300px]">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-slate-700 flex items-center gap-2">
                        <BookOpen size={16} className="text-slate-500" />
                        موجه القالب الأصلي الحالي:
                      </span>
                      <span className="text-xs text-slate-400 font-mono">dir: ltr</span>
                    </div>
                    <div className="flex-1 bg-white text-slate-800 rounded-2xl p-6 font-sans text-sm leading-relaxed overflow-y-auto border border-slate-200 shadow-sm max-h-[550px] ltr select-all whitespace-pre-wrap space-y-1">
                      {fixingTemplate.instruction.split('\n').map((line, idx) => (
                        <div key={idx} className="flex items-start gap-1.5 py-0.5">
                          <span className="text-slate-300 select-none mt-1">•</span>
                          <span className="break-all">{line || ' '}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col gap-6">
                    {/* Proposed text & diff view */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 border-b border-slate-100 pb-3 gap-2">
                        <span className="text-sm font-bold text-slate-800 flex items-center gap-2">
                          <CheckCircle size={18} className="text-blue-600" />
                          المقارنة البصرية للموجه المقترح (مقارنة بالموجه الأصلي)
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                            + إضافات مقترحة (أزرق)
                          </span>
                          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-100 line-through">
                            - محذوفات (أحمر)
                          </span>
                        </div>
                      </div>
                      
                      <div className="bg-white text-slate-800 p-1 font-sans text-sm leading-relaxed overflow-y-auto max-h-[400px] ltr whitespace-pre-wrap space-y-1">
                        {computeSimpleLineDiff(fixingTemplate.instruction, proposedText).map((line, idx) => {
                          if (line.type === 'removed') {
                            return (
                              <div key={idx} className="bg-[#fdf2f4] text-[#8a3c58] line-through decoration-[#8a3c58] px-3 py-1 rounded-lg font-sans text-sm ltr text-left select-none flex items-start gap-1.5 leading-relaxed">
                                <span className="text-rose-400 select-none flex-shrink-0 mt-1">•</span>
                                <span className="break-all">{line.text || ' '}</span>
                              </div>
                            );
                          } else if (line.type === 'added') {
                            return (
                              <div key={idx} className="bg-[#f0f7ff] text-[#0969da] font-semibold px-3 py-1 rounded-lg font-sans text-sm ltr text-left select-all flex items-start gap-1.5 leading-relaxed">
                                <span className="text-blue-400 select-none flex-shrink-0 mt-1">•</span>
                                <span className="break-all">{line.text || ' '}</span>
                              </div>
                            );
                          } else {
                            return (
                              <div key={idx} className="text-slate-700 px-3 py-1 font-sans text-sm ltr text-left flex items-start gap-1.5 leading-relaxed">
                                <span className="text-slate-300 select-none flex-shrink-0 mt-1">•</span>
                                <span className="break-all">{line.text || ' '}</span>
                              </div>
                            );
                          }
                        })}
                      </div>
                    </div>

                    {/* AI Explanation Area */}
                    {proposedExplanation && (
                      <div className="bg-amber-50/50 border border-amber-200/60 rounded-2xl p-5">
                        <h4 className="text-sm font-bold text-amber-900 mb-2 flex items-center gap-2">
                          <MessageSquare size={16} className="text-amber-700" />
                          شرح التغييرات والإصلاحات المطبقة:
                        </h4>
                        <p className="text-sm text-amber-800 leading-relaxed whitespace-pre-line">
                          {proposedExplanation}
                        </p>
                      </div>
                    )}

                    {/* Approval Action Buttons */}
                    <div className="flex items-center gap-3 mt-auto pt-4 border-t border-slate-100">
                      <button
                        onClick={handleApproveFix}
                        disabled={fixingLoading}
                        className="flex-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold py-3.5 px-6 rounded-2xl shadow-lg shadow-emerald-600/10 transition-all flex items-center justify-center gap-2.5 cursor-pointer"
                      >
                        <Check size={20} />
                        اعتماد التعديلات وحفظ القالب للإنتاج
                      </button>
                      <button
                        onClick={() => {
                          setProposedText(null);
                          setProposedExplanation(null);
                        }}
                        disabled={fixingLoading}
                        className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-3.5 px-6 rounded-2xl transition-all cursor-pointer"
                      >
                        إلغاء المقترح
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Left Column: Interactive Actions, Common Fixes, Chat Interface */}
              <div className="lg:col-span-5 p-6 flex flex-col h-full overflow-hidden">
                
                {/* Trigger Analysis & Preset Fixes Container */}
                <div className="flex-shrink-0 space-y-4 mb-4 overflow-y-auto max-h-[55%]">
                  {/* Analysis Trigger Card */}
                  <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/20 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm">تحليل ورصد مشاكل القالب</h4>
                      <div className="flex items-center gap-2 mt-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer font-medium select-none">
                          <input
                            type="checkbox"
                            checked={groundWithSearch}
                            onChange={(e) => setGroundWithSearch(e.target.checked)}
                            className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4"
                          />
                          <span>التحقق والتحليل عبر بحث Google 🌐 (اختياري)</span>
                        </label>
                      </div>
                    </div>
                    <button
                      onClick={() => handleAnalyzeTemplate(fixingTemplate)}
                      disabled={fixingLoading}
                      className="bg-primary hover:bg-primary-hover disabled:opacity-60 text-white font-semibold text-xs px-4 py-2.5 rounded-xl shadow-md shadow-primary/10 transition-all flex items-center gap-2 cursor-pointer self-start sm:self-center"
                    >
                      {fixingLoading ? (
                        <div className="animate-spin rounded-full h-3 w-3 border-2 border-white border-t-transparent" />
                      ) : (
                        <Activity size={14} className="animate-pulse" />
                      )}
                      تحليل ورصد
                    </button>
                  </div>

                  {/* Issues Warning Box if any discovered */}
                  {fixingIssues.length > 0 && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 animate-fade-in">
                      <div className="flex items-center gap-2 mb-2.5 text-rose-800">
                        <AlertCircle size={16} className="text-rose-600 flex-shrink-0" />
                        <span className="text-xs font-bold">تم رصد نقاط الضعف التالية في القالب (انقر للإضافة للدردشة لتعديلها):</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pr-2">
                        {fixingIssues.map((issueKey, idx) => {
                          const issueMeta: Record<string, { label: string; actionText: string }> = {
                            image_video_contradiction: {
                              label: "تضارب تفاصيل الصورة والفيديو",
                              actionText: "إزالة التناقض بين تفاصيل الصورة والفيديو"
                            },
                            weak_image_adherence: {
                              label: "ضعف الالتزام بموجه الصورة",
                              actionText: "تعزيز الالتزام بصورة المنتج (موجه الصورة)"
                            },
                            weak_video_consistency: {
                              label: "ضعف ثبات المنتج عبر اللقطات",
                              actionText: "تعزيز الالتزام بتفاصيل صورة المنتج عبر جميع المشاهد (موجه الفيديو)"
                            },
                            hallucination_morphing_risk: {
                              label: "مخاطر الهلوسة والتشوه البصري",
                              actionText: "إصلاح تفاصيل الهلوسة والتشوه"
                            }
                          };
                          const meta = issueMeta[issueKey] || { label: issueKey, actionText: issueKey };
                          return (
                            <button
                              key={idx}
                              onClick={() => {
                                const labelToAdd = meta.actionText;
                                setFixingInput(prev => {
                                  const trimmed = prev.trim();
                                  if (!trimmed) return labelToAdd;
                                  if (trimmed.includes(labelToAdd)) return prev;
                                  return `${trimmed} + ${labelToAdd}`;
                                });
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-lg border border-rose-200 transition-all cursor-pointer flex items-center gap-1"
                              title="انقر للإضافة إلى صندوق النص لتطبيق الإصلاح"
                            >
                              <span>+</span>
                              <span>{meta.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Common Fixes Section */}
                  <div>
                    <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2.5">الإصلاحات الفورية الشائعة (حجم أزرار مصغر):</h4>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleApplyFix(fixingTemplate, 'removeContradiction')}
                        disabled={fixingLoading}
                        className="px-3 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-full hover:border-primary/40 transition-all cursor-pointer font-medium"
                      >
                        إزالة التناقضات
                      </button>

                      <button
                        onClick={() => handleApplyFix(fixingTemplate, 'adhereImage')}
                        disabled={fixingLoading}
                        className="px-3 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-full hover:border-primary/40 transition-all cursor-pointer font-medium"
                      >
                        تعزيز صورة المنتج
                      </button>

                      <button
                        onClick={() => handleApplyFix(fixingTemplate, 'adhereVideo')}
                        disabled={fixingLoading}
                        className="px-3 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-full hover:border-primary/40 transition-all cursor-pointer font-medium"
                      >
                        هوية المنتج عبر اللقطات
                      </button>

                      <button
                        onClick={() => handleApplyFix(fixingTemplate, 'fixHallucination')}
                        disabled={fixingLoading}
                        className="px-3 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-full hover:border-primary/40 transition-all cursor-pointer font-medium"
                      >
                        علاج الهلوسة البصرية
                      </button>
                    </div>
                  </div>

                  {/* Inactive Roadmap Future Feature inside Smart Fix Modal (RM-05 Iterative Feedback Optimization) */}
                  <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 opacity-85 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Lock size={13} className="text-slate-500" />
                        التحسين التفاعلي بتقييمات الصور والفيديوهات (Feedback Optimization)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                        قريباً — خارطة الطريق (RM-05)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      البيانات المخزنة حالياً لهذا القالب: عدد الاستخدامات ({fixingTemplate.usageCount || 0}) • تقييم الصورة ({fixingTemplate.imageAvgRating ?? 'لا يوجد'}) • تقييم الفيديو ({fixingTemplate.videoAvgRating ?? 'لا يوجد'}). سيتم تفعيل التحسين التفاعلي التلقائي في المرحلة القادمة.
                    </p>
                  </div>
                </div>

                {/* Chat Message History Area */}
                <div className="flex-1 overflow-y-auto border border-slate-100 rounded-2xl bg-slate-50/30 p-4 mb-4 flex flex-col gap-3 min-h-[120px]">
                  {fixingMessages.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`flex flex-col max-w-[85%] ${
                        msg.role === 'user' ? 'self-end items-end' : 'self-start items-start'
                      }`}
                    >
                      <div
                        className={`rounded-2xl px-4 py-2.5 text-xs leading-relaxed ${
                          msg.role === 'user'
                            ? 'bg-primary text-white font-medium rounded-tr-none'
                            : 'bg-white border border-slate-200/80 text-slate-800 rounded-tl-none shadow-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                      
                      {/* Inner block indicators like list of issues or updated templates within chat */}
                      {msg.issues && msg.issues.length > 0 && (
                        <div className="mt-1.5 mr-2 bg-rose-50 border border-rose-100 rounded-xl p-2.5 text-[11px] text-rose-700 w-full max-w-sm">
                          <p className="font-bold mb-1 flex items-center gap-1"><AlertCircle size={12} /> النقاط المرصودة (انقر للإضافة للدردشة لتعديلها):</p>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {msg.issues.map((issueKey, sIdx) => {
                              const issueMeta: Record<string, { label: string; actionText: string }> = {
                                image_video_contradiction: {
                                  label: "تضارب تفاصيل الصورة والفيديو",
                                  actionText: "إزالة التناقض بين تفاصيل الصورة والفيديو"
                                },
                                weak_image_adherence: {
                                  label: "ضعف الالتزام بموجه الصورة",
                                  actionText: "تعزيز الالتزام بصورة المنتج (موجه الصورة)"
                                },
                                weak_video_consistency: {
                                  label: "ضعف ثبات المنتج عبر اللقطات",
                                  actionText: "تعزيز الالتزام بتفاصيل صورة المنتج عبر جميع المشاهد (موجه الفيديو)"
                                },
                                hallucination_morphing_risk: {
                                  label: "مخاطر الهلوسة والتشوه البصري",
                                  actionText: "إصلاح تفاصيل الهلوسة والتشوه"
                                }
                              };
                              const meta = issueMeta[issueKey] || { label: issueKey, actionText: issueKey };
                              return (
                                <button
                                  key={sIdx}
                                  onClick={() => {
                                    const labelToAdd = meta.actionText;
                                    setFixingInput(prev => {
                                      const trimmed = prev.trim();
                                      if (!trimmed) return labelToAdd;
                                      if (trimmed.includes(labelToAdd)) return prev;
                                      return `${trimmed} + ${labelToAdd}`;
                                    });
                                  }}
                                  className="px-2 py-1 text-[10px] font-semibold bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-lg border border-rose-200 transition-all cursor-pointer flex items-center gap-1"
                                >
                                  <span>+</span>
                                  <span>{meta.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {fixingLoading && (
                    <div className="self-start flex items-center gap-2 bg-white border border-slate-100 rounded-2xl px-4 py-2.5 shadow-sm">
                      <div className="flex space-x-1 space-x-reverse items-center">
                        <div className="h-1.5 w-1.5 bg-primary rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                        <div className="h-1.5 w-1.5 bg-primary rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                        <div className="h-1.5 w-1.5 bg-primary rounded-full animate-bounce"></div>
                      </div>
                      <span className="text-[10px] text-slate-400 font-bold">جاري معالجة طلبك وتوليد التحسينات...</span>
                    </div>
                  )}
                </div>

                {/* Chat Custom Prompt Input Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!fixingInput.trim()) return;
                    handleApplyFix(fixingTemplate, 'custom', fixingInput);
                    setFixingInput('');
                  }}
                  className="flex gap-2 flex-shrink-0"
                >
                  <input
                    type="text"
                    value={fixingInput}
                    onChange={(e) => setFixingInput(e.target.value)}
                    disabled={fixingLoading}
                    placeholder="اكتب تعديلاً مخصصاً هنا... (مثال: اجعل المشهد الأخير يبدو ليلياً)"
                    className="flex-1 px-4 py-3 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-primary focus:border-primary outline-none text-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={fixingLoading || !fixingInput.trim()}
                    className="bg-primary hover:bg-primary-hover disabled:opacity-50 text-white p-3 rounded-xl shadow-md shadow-primary/10 transition-all flex-shrink-0 flex items-center justify-center cursor-pointer"
                  >
                    <Send size={16} />
                  </button>
                </form>

              </div>

            </div>
          </motion.div>
        </div>
      )}

      {/* Template Version History & Restore Modal */}
      {historyModalTemplate && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            dir="rtl"
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <History size={20} className="text-primary" />
                  <span>سجل الإصدارات واستعادة النسخ — {historyModalTemplate.name}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  الإصدار النشط حالياً: <span className="font-mono font-bold text-slate-800">v{historyModalTemplate.version || 1}</span> • يتم حفظ نسخة احتياطية تلقائياً قبل أي تعديل يدوي أو إصلاح ذكي
                </p>
              </div>
              <button
                onClick={() => setHistoryModalTemplate(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {/* Active Version Card */}
              <div className="p-4 rounded-xl border-2 border-emerald-500 bg-emerald-50/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                    <CheckCircle size={14} className="text-emerald-600" />
                    الإصدار النشط حالياً (v{historyModalTemplate.version || 1})
                  </span>
                  {historyModalTemplate.updatedAt && (
                    <span className="text-[11px] text-slate-500 font-mono">
                      {new Date(historyModalTemplate.updatedAt).toLocaleString('ar-SA')}
                    </span>
                  )}
                </div>
                <pre className="text-xs font-mono text-slate-800 bg-white p-3 rounded-lg border border-emerald-200 max-h-40 overflow-y-auto whitespace-pre-wrap" dir="ltr">
                  {historyModalTemplate.instruction}
                </pre>
              </div>

              {/* Prior Versions List */}
              {(!historyModalTemplate.versionHistory || historyModalTemplate.versionHistory.length === 0) ? (
                <div className="text-center py-10 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <History size={28} className="text-slate-400 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-700">لا توجد إصدارات سابقة محفوظة لهذا القالب بعد</p>
                  <p className="text-xs text-slate-500 mt-1">عند إجراء أي تعديل يدوي أو إصلاح ذكي، سيظهر الإصدار السابق هنا مع إمكانية استعادته بضغطة زر.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-600">الإصدارات السابقة المحفوظة ({historyModalTemplate.versionHistory.length}):</h4>
                  {historyModalTemplate.versionHistory.map((ver, idx) => (
                    <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-800 text-white">
                            v{ver.version}
                          </span>
                          <span className="text-xs font-bold text-slate-800">
                            {ver.changeNote || 'نسخة سابقة'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500 font-mono">
                            {ver.savedAt ? new Date(ver.savedAt).toLocaleString('ar-SA') : ''}
                          </span>
                          <button
                            type="button"
                            disabled={restoringVersion}
                            onClick={() => handleRestoreTemplateVersion(historyModalTemplate, ver)}
                            className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw size={13} />
                            <span>استعادة هذا الإصدار</span>
                          </button>
                        </div>
                      </div>
                      <pre className="text-xs font-mono text-slate-700 bg-white p-3 rounded-lg border border-slate-200 max-h-40 overflow-y-auto whitespace-pre-wrap" dir="ltr">
                        {ver.instruction}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
