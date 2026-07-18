import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ShieldAlert, Plus, Trash2, Edit2, Save, X, CheckCircle, AlertCircle, Sparkles, MessageSquare, Wrench, BookOpen, Terminal, Settings, Activity, Send, Upload, Download, Check, FileJson } from 'lucide-react';
import { collection, query, getDocs, addDoc, updateDoc, deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';

export interface SeedanceTemplate {
  id?: string;
  name: string;
  category: string;
  instruction: string;
  group?: 'universal' | 'seedance' | 'omni';
}

const CATEGORIES = [
  { id: 'scrub', label: 'سنفرة (Scrub)' },
  { id: 'butter', label: 'الزبدة (Butter)' },
  { id: 'shaveOil', label: 'زيت الحلاقة (Shave Oil)' },
  { id: 'gelWash', label: 'جل الاستحمام (Gel Wash)' },
  { id: 'general', label: 'عام (General)' }
];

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
  
  // Custom notifications feedback
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<'legacy' | 'agent' | 'skills'>('legacy');
  
  // Agent Chat States
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'model'; text: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  // Skills & Tools States
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const [tools, setTools] = useState<AgentTool[]>([]);
  const [editingSkill, setEditingSkill] = useState<AgentSkill | null>(null);
  const [isAddingNewSkill, setIsAddingNewSkill] = useState(false);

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
          fetchedSkills.push({ id: d.id, ...d.data() } as AgentSkill);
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
          fetchedTools.push({ id: d.id, ...d.data() } as AgentTool);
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
    if (!confirm("هل أنت متأكد من رغبتك في حذف هذه المهارة نهائياً؟")) return;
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
        const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as SeedanceTemplate));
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
"A cosmetics commercial of a female right hand entering the scene, taking a scoop of the wet substance. The camera cuts to a close-up shot of her using the index and middle fingers to spread the mixture on the left inner forearm in a deliberate movement. The substance behave like a fruit jam, a semi-translucent, granular substance.The substance has the consistency of a thick, wet, a jam-like slurry wet mixture. It is spread in an uneven, somewhat oval patch midway between the wrist and the elbow. The index finger of the opposite hand (featuring a long, almond-shaped manicure) is actively pressing into and smearing the product."`
      },
      {
        name: 'سنفرة الحمام 2',
        category: 'scrub',
        instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"Put the [PRODUCT_NAME] in the reference image on a minimalist bathroom setup, having wet or vaporized environment."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A female hand enters the frame and gently picks up an open jar. The camera shifts to reveal an upper shot of a Saudi woman in her 20s. It’s a headshot: she wears a simple, authentic Saudi headscarf and abaya).\\nShe lifts the open jar close to her nose and enjoys its scent. Her eyes are already half-closed, and a subtle, almost imperceptible smile forms—quietly expressing enjoyment and freshness.\\nThen she opens her eyes—not looking at the jar, but directly into the camera. The eye contact lasts for only half a second. No words. No exaggerated emotion. Just a calm, intriguing look, as if she’s holding a secret the viewer doesn’t yet understand—something they’re missing.\\nShe then pulls the jar slightly closer to herself, almost protectively. Her gaze drops back to it, and she closes her eyes again, returning to the moment.\\nThroughout the scene, her performance feels natural and refined, with Hollywood-level subtlety."`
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
(no subtitles)"`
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
Hard cut to the forearm, now carrying a clean, luminous oil sheen — skin visibly moisturized and gleaming. The same hand lifts the product bottle directly up toward the lens, label facing camera and remaining readable — a triumphant, authentic UGC-style presentation, giving the product a casual, playful slight shake gesture of approval."`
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
Hard cut to the same hand that is already slightly covered with foam while lifting the exact product directly up to the lens with the label faces camera briefly and remains readable, a shot of a triumphant, authentic UGC-style presentation, giving the product a casual, playful slight shake gesture of approval."`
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
Hard cut to a static top-down camera close-up of turbulent pool water reflecting bright light. The **[PRODUCT_COLOR]** Shave Oil bottle drifts towards the top right as the water continues to ripple under harsh sunlight with high-contrast water caustics, showcasing internal refraction within the clear vessel."`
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
Hard cut to a close-up with soft, elegant rim lighting emphasizing fluid translucency against a smooth, light blue gradient studio background. A thick, **[PRODUCT_COLOR]** gel is squeezed from the bottle as shown in flip-flop cap open.jpg, pouring in a continuous, viscous ribbon onto the golden cap of the Gel Wash bottle, pooling heavily before sliding down the wet label for a polished visual payoff."`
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
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Scrub jar and a small Scrub jar side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`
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
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Shave Oil bottle and a small Shave Oil bottle side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`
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
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Gel Wash bottle and a small Gel Wash bottle side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`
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
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Whipped Butter jar and a small Whipped Butter jar side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`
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
Hard cut to a slow-motion tracking shot down the forearm. Clean shower water rinses the foam away completely, leaving the bare forearm looking radiant, heavily hydrated, and beautifully beaded with water droplets against glistening wet shower tiles."`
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
Hard cut to a sharp close-up tracking shot. A clean stream of water washes over the forearm, completely flushing away the scrub granules to reveal a polished, smooth, and revitalized bare skin surface under crisp directional shower lighting."`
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
Hard cut to a close-up tracking shot along the skin surface. A razor glides smoothly down the forearm, cleanly removing the oil layer and leaving a bare, wet, glistening path beneath bright overhead light catching the water droplets."`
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
Hard cut to a smooth, slow-motion beauty shot of the forearm held up to the light, fully moisturized with a subtle, healthy, non-greasy satin sheen, showcasing the deep skin hydration result under soft, flattering bedroom lighting."`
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
- SUBJECT & DETAILED ACTION: Fingers manipulate the scooped scrub, holding it above the jar, showing that the scooped chunk retains its structural integrity."`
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
- LIGHTING, CAMERA & TRANSITION: Bright, flattering lighting emphasizing the creamy, thick texture of the foam."`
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
- LIGHTING, CAMERA & TRANSITION: Slow-motion close-up tracking shot."`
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
- LIGHTING, CAMERA & TRANSITION: Bright, warm, flattering lighting showing the skin's healthy luster."`
      }
    ];
  };

  const seedInitialTemplates = async () => {
    try {
      const defaultTemplates = getDefaultTemplates();
      const added = [];
      for (const tpl of defaultTemplates) {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'seedanceTemplates'), {
            ...tpl,
            group: tpl.group || 'universal'
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'seedanceTemplates');
          throw err;
        }
        added.push({ id: docRef.id, ...tpl });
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
      if (isAddingNew) {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'seedanceTemplates'), {
            name: editingTemplate.name,
            category: editingTemplate.category,
            instruction: editingTemplate.instruction,
            group: editingTemplate.group || 'universal'
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'seedanceTemplates');
          throw err;
        }
        setTemplates([...templates, { ...editingTemplate, id: docRef.id, group: editingTemplate.group || 'universal' }]);
        showSuccess("تمت إضافة القالب الجديد بنجاح وحفظه في السحابة.");
      } else {
        if (!editingTemplate.id) return;
        try {
          await updateDoc(doc(db, 'seedanceTemplates', editingTemplate.id), {
            name: editingTemplate.name,
            category: editingTemplate.category,
            instruction: editingTemplate.instruction,
            group: editingTemplate.group || 'universal'
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `seedanceTemplates/${editingTemplate.id}`);
          throw err;
        }
        setTemplates(templates.map(t => t.id === editingTemplate.id ? { ...editingTemplate, group: editingTemplate.group || 'universal' } : t));
        showSuccess("تم تحديث القالب بنجاح وحفظ التغييرات.");
      }
      setEditingTemplate(null);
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
      const headers = ['name', 'category', 'instruction', 'group'];
      const csvRows = [headers.join(',')];
      
      for (const t of templates) {
        const row = [
          escapeCSVField(t.name),
          escapeCSVField(t.category),
          escapeCSVField(t.instruction),
          escapeCSVField(t.group || 'universal')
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

  const handleImportTemplates = async (mode: 'append' | 'overwrite') => {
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
      
      if (nameIdx === -1 || instructionIdx === -1) {
        throw new Error("ملف CSV غير صالح. يجب أن يحتوي على أعمدة بالأسماء التالية على الأقل: 'name' و 'instruction'.");
      }

      const validTemplates: Omit<SeedanceTemplate, 'id'>[] = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (row.length === 0) continue;
        
        const name = row[nameIdx]?.trim();
        const instruction = row[instructionIdx]?.trim();
        if (!name || !instruction) {
          continue; // Skip lines missing name or instruction
        }
        
        const category = categoryIdx !== -1 && row[categoryIdx] ? row[categoryIdx].trim() : 'general';
        const group = groupIdx !== -1 && row[groupIdx] ? row[groupIdx].trim() : 'universal';
        
        validTemplates.push({
          name,
          category: category as any,
          instruction,
          group: group as any
        });
      }

      if (validTemplates.length === 0) {
        throw new Error("لم يتم العثور على أي قوالب صالحة في الملف المستورد (تأكد من وجود اسم وتوجيهات لكل قالب).");
      }

      if (mode === 'overwrite') {
        const q = query(collection(db, 'seedanceTemplates'));
        const snapshot = await getDocs(q);
        for (const docSnap of snapshot.docs) {
          await deleteDoc(doc(db, 'seedanceTemplates', docSnap.id));
        }
      }

      const added: SeedanceTemplate[] = [];
      for (const tpl of validTemplates) {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'seedanceTemplates'), tpl);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'seedanceTemplates');
          throw err;
        }
        added.push({ id: docRef.id, ...tpl });
      }

      if (mode === 'overwrite') {
        setTemplates(added);
      } else {
        setTemplates(prev => [...prev, ...added]);
      }

      showSuccess(`تم استيراد ${validTemplates.length} قالب بنجاح من ملف CSV (${mode === 'overwrite' ? 'استبدال كامل' : 'دمج وإضافة'}).`);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      console.error("Error importing templates:", err);
      showError(err.message || "حدث خطأ أثناء استيراد القوالب.");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSelectTemplate = (id: string) => {
    setSelectedTemplateIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    const allIds = templates.map(t => t.id).filter(Boolean) as string[];
    if (selectedTemplateIds.length === allIds.length) {
      setSelectedTemplateIds([]);
    } else {
      setSelectedTemplateIds(allIds);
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
      </div>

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
                onClick={() => {
                  setIsAddingNew(true);
                  setEditingTemplate({
                    name: '', category: 'scrub', instruction: ''
                  });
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
                  className="bg-white border border-border-custom hover:border-primary text-text-dark px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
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
                    className="hidden"
                    id="import-file-input"
                  />
                  <label
                    htmlFor="import-file-input"
                    className="bg-white border border-border-custom hover:border-primary text-text-dark px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
                  >
                    <Upload size={16} className="text-primary" />
                    {selectedFile ? selectedFile.name : "اختر ملف CSV لاستيراد القوالب (Import)"}
                  </label>
                </div>

                {selectedFile && (
                  <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-100 px-3 py-1.5 rounded-xl">
                    <span className="text-xs text-indigo-700 font-bold">طريقة الاستيراد:</span>
                    <button
                      onClick={() => handleImportTemplates('append')}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer"
                    >
                      دمج مع الحالي (Merge)
                    </button>
                    <button
                      onClick={() => {
                        if (confirm("تحذير: هذا الخيار سيقوم بحذف جميع القوالب الحالية في قاعدة البيانات واستبدالها بالقوالب الموجودة في الملف. هل أنت متأكد؟")) {
                          handleImportTemplates('overwrite');
                        }
                      }}
                      className="bg-danger hover:opacity-90 text-white text-xs px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer"
                    >
                      استبدال الكل (Overwrite)
                    </button>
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

              {/* Bulk Selection and Delete Control */}
              <div className="flex items-center gap-3">
                <button
                  onClick={handleToggleSelectAll}
                  className="bg-white border border-border-custom hover:bg-slate-50 text-text-dark px-3.5 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={templates.length > 0 && selectedTemplateIds.length === templates.length}
                    onChange={() => {}} // Controlled by button click
                    className="rounded text-primary focus:ring-primary h-4 w-4 border-slate-300 pointer-events-none"
                  />
                  <span>تحديد الكل ({templates.length})</span>
                </button>

                {selectedTemplateIds.length > 0 && (
                  <>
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
                        className="bg-danger-light border border-danger text-danger hover:bg-danger hover:text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer animate-pulse"
                      >
                        <Trash2 size={16} />
                        حذف المحدد ({selectedTemplateIds.length})
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          ) : (
            <div className="space-y-4">
              {templates.map(template => (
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
                  
                  <div className="flex-1 flex justify-between items-start flex-wrap gap-4">
                    <div>
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <span className="text-xs font-bold text-primary bg-primary-light px-2 py-0.5 rounded-md">
                          {CATEGORIES.find(c => c.id === template.category)?.label || template.category}
                        </span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                          template.group === 'seedance' 
                            ? 'bg-amber-100 text-amber-700 border border-amber-200' 
                            : template.group === 'omni' 
                              ? 'bg-purple-100 text-purple-700 border border-purple-200' 
                              : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                        }`}>
                          {template.group === 'seedance' 
                            ? 'Seedance 2.0' 
                            : template.group === 'omni' 
                              ? 'Omni Flash' 
                              : 'شامل (Universal)'}
                        </span>
                        <h3 className="font-bold text-text-dark text-lg">{template.name}</h3>
                      </div>
                      <p className="text-sm text-text-light line-clamp-2 max-w-3xl">
                        {template.instruction}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setIsAddingNew(false);
                          setEditingTemplate(template);
                        }}
                        className="bg-white border border-border-custom hover:bg-slate-50 text-text-light px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
                      >
                        <Edit2 size={16} />
                        تعديل
                      </button>
                      
                      {deleteConfirmId === template.id ? (
                        <div className="flex bg-danger-light rounded-lg p-1 border border-danger items-center justify-between min-w-[150px]">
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
                          className="bg-white border border-danger text-danger px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer hover:bg-danger-light"
                        >
                          <Trash2 size={16} />
                          حذف
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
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
                            skill.associatedModel === 'seedance-2.0'
                              ? 'bg-amber-100 text-amber-700 border border-amber-200'
                              : skill.associatedModel === 'gemini-omni-flash-preview'
                                ? 'bg-purple-100 text-purple-700 border border-purple-200'
                                : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                          }`}>
                            {skill.associatedModel === 'seedance-2.0'
                              ? 'Seedance 2.0'
                              : skill.associatedModel === 'gemini-omni-flash-preview'
                                ? 'Omni Flash'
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
                      <button
                        onClick={() => handleDeleteSkill(skill.id)}
                        className="text-xs text-danger font-bold flex items-center gap-1 hover:underline hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 size={12} />
                        حذف
                      </button>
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
                        <option value="seedance-2.0">Seedance 2.0 (Fal AI)</option>
                        <option value="gemini-omni-flash-preview">Omni Flash (Gemini)</option>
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
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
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
                <label className="block text-sm font-medium text-text-dark mb-2">مجموعة النموذج المتوافقة (Group)</label>
                <select
                  value={editingTemplate.group || 'universal'}
                  onChange={(e) => setEditingTemplate({...editingTemplate, group: e.target.value as any})}
                  className="w-full px-4 py-2 border border-border-custom rounded-xl focus:ring-2 focus:ring-primary focus:border-primary outline-none text-sm"
                >
                  <option value="universal">شامل (Universal)</option>
                  <option value="seedance">Seedance 2.0 (Fal AI)</option>
                  <option value="omni">Omni Flash (Gemini)</option>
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
    </div>
  );
}
