import {apiFetch} from '../lib/apiFetch'
import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, where, deleteDoc, doc, updateDoc, addDoc, getDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateVideo, generateImage, getUserApiKey, generateSeedancePrompts } from '../lib/gemini';
import { IMAGE_MODELS, VIDEO_MODELS, DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, normalizeVideoModel, inferVideoModelFromPost, isSeedanceVideoModel } from '../lib/constants';
import {
  parseTemplateMetadata,
  EnrichedTemplate,
  IMAGE_FEEDBACK_TAGS,
  VIDEO_FEEDBACK_TAGS,
  syncTemplateFeedbackStats,
  recordTemplateUsage
} from '../lib/templateUtils';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Filter,
  Calendar as CalendarIcon,
  MoreVertical,
  Trash2,
  Edit3,
  Image as ImageIcon,
  Video,
  Play,
  RefreshCw,
  Loader2,
  Wand2,
  Download,
  CheckSquare,
  Clock,
  Star,
  MessageSquarePlus,
  Layers,
  AlertTriangle,
  Sparkles,
  Lock,
  CheckCircle2,
  X
} from 'lucide-react';
import VideoPlayer from '../components/VideoPlayer';

interface Post {
  id: string;
  campaignId: string;
  productId: string;
  productName?: string;
  platform: string;
  type: string;
  idea: string;
  scenario?: string;
  script?: string;
  imagePrompt?: string;
  imageUrl?: string;
  imageGeneratedAt?: string;
  videoPrompt?: string;
  durationSeconds?: number | null;
  videoUrl?: string;
  videoGeneratedAt?: string;
  videoStatus?: 'pending' | 'generating' | 'completed' | 'failed';
  videoModel?: string;
  templateId?: string;
  templateName?: string;
  templateCode?: string;
  imageRating?: number;
  imageFeedback?: string;
  imageFeedbackTags?: string[];
  videoRating?: number;
  videoFeedback?: string;
  videoFeedbackTags?: string[];
  ratedAt?: string;
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  scheduledDate?: string;
  createdAt: string;
}

export default function ContentLibrary() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [templates, setTemplates] = useState<EnrichedTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPlatform, setFilterPlatform] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterTemplate, setFilterTemplate] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc' | 'video_desc' | 'created_desc' | 'rating_desc'>('desc');
  const [activeMenu, setActiveMenu] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<LibraryItem & { editInstruction?: string }>({} as any);
  const [isEditingModalOpen, setIsEditingModalOpen] = useState(false);
  const [editTab, setEditTab] = useState<'image_nano' | 'image_prompt' | 'video_prompt'>('image_nano');
  const [saveAsCopy, setSaveAsCopy] = useState(false);
  const [templateChangedInModal, setTemplateChangedInModal] = useState(false);
  const [isAdaptingTemplateInModal, setIsAdaptingTemplateInModal] = useState(false);

  // Feedback modal state for rich comments + diagnostic tags on either Image or Video
  const [feedbackModalItem, setFeedbackModalItem] = useState<LibraryItem | null>(null);
  const [feedbackRating, setFeedbackRating] = useState<number>(0);
  const [feedbackComment, setFeedbackComment] = useState<string>('');
  const [feedbackTags, setFeedbackTags] = useState<string[]>([]);
  const [isSavingFeedback, setIsSavingFeedback] = useState(false);

  const [reschedulingPost, setReschedulingPost] = useState<Post | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [generatingVideoId, setGeneratingVideoId] = useState<string | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedPosts, setSelectedPosts] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);

  const [selectedImageModel, setSelectedImageModel] = useState<string>(DEFAULT_IMAGE_MODEL);
  const [selectedVideoModel, setSelectedVideoModel] = useState<string>(DEFAULT_VIDEO_MODEL);

  useEffect(() => {
    const fetchGlobalDefaults = async () => {
      try {
        const settingsDoc = await getDoc(doc(db, 'settings', 'ai_models'));
        if (settingsDoc.exists()) {
          const settings = settingsDoc.data();
          if (settings.defaultImageModel) setSelectedImageModel(settings.defaultImageModel);
          if (settings.defaultVideoModel) {
            setSelectedVideoModel(normalizeVideoModel(settings.defaultVideoModel));
          }
        }
        const tplSnap = await getDocs(query(collection(db, 'seedanceTemplates')));
        const rawTpls = tplSnap.docs
          .map(d => ({ ...d.data(), id: d.id } as any))
          .filter(t => t.status !== 'draft' && t.active !== false);
        setTemplates(rawTpls.map(t => parseTemplateMetadata(t)));
      } catch (err) {
        console.error("Error fetching defaults for modal:", err);
      }
    };
    fetchGlobalDefaults();
  }, []);

  const fetchPosts = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    try {
      setErrorMsg(null);
      const q = query(
        collection(db, 'posts'),
        where('authorId', '==', auth.currentUser.uid)
      );
      const snapshot = await getDocs(q);
      const fetchedPosts = snapshot.docs.map(docSnap => ({ ...docSnap.data(), id: docSnap.id } as Post));

      const parseDate = (val: any) => {
        if (!val) return 0;
        if (typeof val === 'string') return new Date(val).getTime() || 0;
        if (val && typeof val.toDate === 'function') return val.toDate().getTime() || 0;
        if (val && typeof val.seconds === 'number') return val.seconds * 1000;
        const t = new Date(val).getTime();
        return isNaN(t) ? 0 : t;
      };

      fetchedPosts.sort((a, b) => parseDate(b.createdAt) - parseDate(a.createdAt));
      setPosts(fetchedPosts);
    } catch (error: any) {
      if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
        setErrorMsg("لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.");
      } else {
        try {
          handleFirestoreError(error, OperationType.GET, 'posts');
        } catch (e) {
          console.error(e);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchPosts();
      } else {
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // Extract template name from post fields or legacy idea string
  const getPostTemplateDisplay = (post: Post): { name: string; code?: string } | null => {
    if (post.templateName) {
      return { name: post.templateName, code: post.templateCode };
    }
    if (post.idea && post.idea.includes(' - ')) {
      const afterDash = post.idea.split(' - ')[1]?.split(' (')[0]?.trim();
      if (afterDash) return { name: afterDash };
    }
    return null;
  };

  // Quick 1-click star rating directly on card (separate for image vs video)
  const handleQuickRate = async (item: LibraryItem, stars: number) => {
    const { post, mediaType } = item;
    const isVideo = mediaType === 'video';
    const field = isVideo ? 'videoRating' : 'imageRating';
    const nowIso = new Date().toISOString();

    const updates: Partial<Post> = {
      [field]: stars,
      ratedAt: nowIso
    };

    setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, ...updates } : p)));
    try {
      await updateDoc(doc(db, 'posts', post.id), updates);
      const tplDisplay = getPostTemplateDisplay(post);
      await syncTemplateFeedbackStats(post.templateId, post.templateName || tplDisplay?.name);
    } catch (e) {
      console.error("Error saving quick rating:", e);
    }
  };

  const openFeedbackModal = (item: LibraryItem) => {
    const isVideo = item.mediaType === 'video';
    setFeedbackModalItem(item);
    setFeedbackRating(isVideo ? (item.post.videoRating || 0) : (item.post.imageRating || 0));
    setFeedbackComment(isVideo ? (item.post.videoFeedback || '') : (item.post.imageFeedback || ''));
    setFeedbackTags(isVideo ? (item.post.videoFeedbackTags || []) : (item.post.imageFeedbackTags || []));
  };

  const handleSaveFeedbackModal = async () => {
    if (!feedbackModalItem) return;
    setIsSavingFeedback(true);
    const { post, mediaType } = feedbackModalItem;
    const isVideo = mediaType === 'video';
    const nowIso = new Date().toISOString();

    const updates: Partial<Post> = isVideo
      ? {
          videoRating: feedbackRating,
          videoFeedback: feedbackComment.trim(),
          videoFeedbackTags: feedbackTags,
          ratedAt: nowIso
        }
      : {
          imageRating: feedbackRating,
          imageFeedback: feedbackComment.trim(),
          imageFeedbackTags: feedbackTags,
          ratedAt: nowIso
        };

    try {
      await updateDoc(doc(db, 'posts', post.id), updates);
      setPosts(prev => prev.map(p => (p.id === post.id ? { ...p, ...updates } : p)));
      const tplDisplay = getPostTemplateDisplay(post);
      await syncTemplateFeedbackStats(post.templateId, post.templateName || tplDisplay?.name);
      setFeedbackModalItem(null);
    } catch (e) {
      console.error("Failed saving detailed feedback:", e);
    } finally {
      setIsSavingFeedback(false);
    }
  };

  // Apply a new template inside the Edit & Regenerate Modal (enforcing Strict Image-to-Video Coupling)
  const handleApplyNewTemplateInModal = async (newTemplateId: string) => {
    if (!editingItem?.post || !newTemplateId) return;
    const tpl = templates.find(t => t.id === newTemplateId);
    if (!tpl) return;

    setIsAdaptingTemplateInModal(true);
    try {
      let prodName = editingItem.post.productName || 'Tree Hut Product';
      let prodDesc = '';
      let prodCat = tpl.category;

      if (editingItem.post.productId) {
        try {
          const pDoc = await getDoc(doc(db, 'products', editingItem.post.productId));
          if (pDoc.exists()) {
            const pData = pDoc.data();
            prodName = pData.name || prodName;
            prodDesc = pData.description || '';
            prodCat = pData.category || prodCat;
          }
        } catch (_e) {}
      }

      const targetVideoModel = tpl.modelPipeline === 'seedance-2.5' ? 'seedance-2.5' : DEFAULT_VIDEO_MODEL;
      setSelectedVideoModel(targetVideoModel);

      const adapted = await generateSeedancePrompts(
        prodName,
        prodDesc,
        3,
        '',
        prodCat,
        [],
        targetVideoModel,
        tpl.id
      );

      // Enforce Strict Image-to-Video Coupling:
      // Switching templates updates both imagePrompt and videoPrompt and forces regenerating the Opening Image (T=0) first
      setTemplateChangedInModal(true);
      setEditTab('image_prompt');
      setEditingItem(prev => ({
        ...prev,
        mediaType: 'image',
        post: {
          ...prev.post,
          idea: adapted.idea || prev.post.idea,
          scenario: adapted.scenario || prev.post.scenario,
          imagePrompt: adapted.imagePrompt || tpl.parsedImagePrompt,
          videoPrompt: adapted.videoPrompt || tpl.parsedVideoPrompt,
          durationSeconds: adapted.durationSeconds ?? null,
          templateId: tpl.id,
          templateName: tpl.name,
          templateCode: tpl.templateCode,
          videoModel: targetVideoModel
        }
      }));
    } catch (e) {
      console.error("Error adapting new template in modal:", e);
    } finally {
      setIsAdaptingTemplateInModal(false);
    }
  };

  const handleDeleteClick = (id: string) => {
    setDeletingPostId(id);
    setActiveMenu(null);
  };

  const confirmDelete = async () => {
    if (!deletingPostId) return;
    try {
      await deleteDoc(doc(db, 'posts', deletingPostId));
      setPosts(prev => prev.filter(p => p.id !== deletingPostId));
    } catch (error: any) {
      try {
        handleFirestoreError(error, OperationType.DELETE, `posts/${deletingPostId}`);
      } catch (e) {
        console.error(e);
      }
    } finally {
      setDeletingPostId(null);
    }
  };

  const filteredPosts = posts.filter(post => {
    const matchesSearch =
      post.idea?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      post.script?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      post.templateName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      post.templateCode?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesPlatform = filterPlatform === 'all' || post.platform === filterPlatform;
    const matchesStatus = filterStatus === 'all' || post.status === filterStatus;
    const matchesTemplate =
      filterTemplate === 'all' ||
      post.templateId === filterTemplate ||
      post.templateName === filterTemplate ||
      getPostTemplateDisplay(post)?.name === filterTemplate;

    return matchesSearch && matchesPlatform && matchesStatus && matchesTemplate;
  });

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'published': return 'منشور';
      case 'scheduled': return 'مجدول';
      case 'draft': return 'مسودة';
      case 'failed': return 'فشل';
      default: return status;
    }
  };

  const handleUpdatePost = async () => {
    if (!editingItem || !editingItem.post) return;

    setIsRegenerating(true);
    try {
      const postId = editingItem.post.id;
      const updates: Partial<Post> = {
        idea: editingItem.post.idea,
        scenario: editingItem.post.scenario,
        script: editingItem.post.script,
        imagePrompt: editingItem.post.imagePrompt,
        durationSeconds: editingItem.post.durationSeconds ?? null,
        videoPrompt: editingItem.post.videoPrompt,
        templateId: editingItem.post.templateId || '',
        templateName: editingItem.post.templateName || '',
        templateCode: editingItem.post.templateCode || '',
        createdAt: new Date().toISOString()
      };

      // STRICT IMAGE-TO-VIDEO COUPLING GUARD:
      // If templateChangedInModal is true, never allow video-only regeneration without regenerating the T=0 Opening Image first
      const mustRegenerateOpeningImage = templateChangedInModal || (editingItem.mediaType === 'image' && editTab !== 'video_prompt');

      if (mustRegenerateOpeningImage) {
        let referenceImageBase64 = undefined;

        if (editTab === 'image_nano' && !templateChangedInModal) {
          try {
            const response = await fetch(editingItem.post.imageUrl || '');
            const blob = await response.blob();
            referenceImageBase64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.readAsDataURL(blob);
            });
          } catch (e) {
            console.error("Failed to fetch current image for editing:", e);
          }
        } else {
          if (editingItem.post.productId) {
            const productDoc = await getDoc(doc(db, 'products', editingItem.post.productId));
            if (productDoc.exists()) {
              const productData = productDoc.data();
              referenceImageBase64 = productData.imageUrls?.[0] || productData.imageUrl || productData.images?.[0]?.local_path || productData.images?.[0]?.remote_url;
            }
          }
        }

        const promptToUse = (editTab === 'image_nano' && !templateChangedInModal)
          ? (editingItem.editInstruction || '')
          : (editingItem.post.imagePrompt || '');
        const newImageUrl = await generateImage(promptToUse, (editingItem.post.platform as any) || "9:16", referenceImageBase64, 3, selectedImageModel);
        const nowImageGenIso = new Date().toISOString();

        const persistedVideoModel = normalizeVideoModel(selectedVideoModel || inferVideoModelFromPost(editingItem.post));

        // Clear old videoUrl so Opening Image (T=0) and Video are strictly coupled!
        const imageUpdates: any = {
          ...updates,
          imageUrl: newImageUrl,
          imageGeneratedAt: nowImageGenIso,
          videoStatus: 'pending',
          videoModel: persistedVideoModel,
          videoUrl: null
        };

        if (templateChangedInModal && editingItem.post.templateId) {
          recordTemplateUsage(editingItem.post.templateId).catch(() => {});
        }

        if (saveAsCopy) {
          const newPostData = {
            ...editingItem.post,
            ...imageUpdates,
            authorId: auth.currentUser?.uid,
            createdAt: nowImageGenIso,
            status: 'draft'
          };
          delete (newPostData as any).id;
          const docRef = await addDoc(collection(db, 'posts'), newPostData);
          setPosts(prev => [{ ...newPostData, id: docRef.id } as Post, ...prev]);
        } else {
          await updateDoc(doc(db, 'posts', postId), imageUpdates);
          setPosts(prev => prev.map(p => p.id === postId ? { ...p, ...imageUpdates, videoUrl: undefined } : p));
        }
      } else if (editingItem.mediaType === 'image' && editTab === 'video_prompt') {
        const persistedVideoModel = normalizeVideoModel(selectedVideoModel || inferVideoModelFromPost(editingItem.post));
        const generalUpdates: any = {
          durationSeconds: editingItem.post.durationSeconds ?? null,
          videoPrompt: editingItem.post.videoPrompt,
          videoModel: persistedVideoModel as any,
          idea: editingItem.post.idea,
          imagePrompt: editingItem.post.imagePrompt,
          videoStatus: 'generating',
          videoUrl: null
        };

        if (saveAsCopy) {
          const newPostData = {
            ...editingItem.post,
            ...generalUpdates,
            authorId: auth.currentUser?.uid,
            createdAt: new Date().toISOString(),
            status: 'draft'
          };
          delete (newPostData as any).id;
          const docRef = await addDoc(collection(db, 'posts'), newPostData);
          const newPost = { ...newPostData, id: docRef.id } as Post;
          setPosts(prev => [newPost, ...prev]);
          handleGenerateVideo(newPost);
        } else {
          await updateDoc(doc(db, 'posts', postId), generalUpdates);
          setPosts(prev => prev.map(p => p.id === postId ? { ...p, ...generalUpdates, videoUrl: undefined } : p));
          const updatedPost = { ...editingItem.post, ...generalUpdates, videoUrl: undefined };
          handleGenerateVideo(updatedPost as Post);
        }
      } else {
        const persistedVideoModel = normalizeVideoModel(selectedVideoModel || inferVideoModelFromPost(editingItem.post));
        const videoUpdates: any = {
          ...updates,
          videoModel: persistedVideoModel,
          videoStatus: 'generating',
          videoUrl: null
        };

        if (saveAsCopy) {
          const newPostData = {
            ...editingItem.post,
            ...videoUpdates,
            authorId: auth.currentUser?.uid,
            createdAt: new Date().toISOString(),
            status: 'draft'
          };
          delete (newPostData as any).id;
          const docRef = await addDoc(collection(db, 'posts'), newPostData);
          const newPost = { ...newPostData, id: docRef.id } as Post;
          setPosts(prev => [newPost, ...prev]);
          handleGenerateVideo(newPost);
        } else {
          await updateDoc(doc(db, 'posts', postId), videoUpdates);
          const updatedPost = { ...editingItem.post, ...videoUpdates, videoUrl: undefined };
          setPosts(prev => prev.map(p => p.id === postId ? updatedPost as Post : p));
          handleGenerateVideo(updatedPost as Post);
        }
      }

      setEditingItem({} as any);
      setIsEditingModalOpen(false);
      setSaveAsCopy(false);
      setTemplateChangedInModal(false);
    } catch (error: any) {
      setErrorMsg(error?.message || "حدث خطأ أثناء حفظ التعديلات أو إعادة التوليد.");
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleReschedule = async () => {
    if (!reschedulingPost || !newDate) return;
    try {
      await updateDoc(doc(db, 'posts', reschedulingPost.id), {
        scheduledDate: new Date(newDate).toISOString(),
        status: 'scheduled'
      });
      setPosts(prev => prev.map(p => p.id === reschedulingPost.id ? { ...p, scheduledDate: new Date(newDate).toISOString(), status: 'scheduled' } : p));
      setReschedulingPost(null);
      setNewDate('');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `posts/${reschedulingPost.id}`);
    }
  };

  const handleGenerateVideo = async (post: Post) => {
    if (!post.imageUrl || !post.videoPrompt) return;

    setGeneratingVideoId(post.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'posts', post.id), { videoStatus: 'generating' });
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, videoStatus: 'generating' } : p));

      const modelToUse = inferVideoModelFromPost(post);
      const videoUrl = await generateVideo(post.imageUrl, post.videoPrompt, "9:16", 3, modelToUse, post.id, post.durationSeconds ?? undefined);
      const videoGeneratedAt = new Date().toISOString();

      await updateDoc(doc(db, 'posts', post.id), {
        videoUrl,
        videoStatus: 'completed',
        videoGeneratedAt,
        videoModel: modelToUse
      });
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, videoUrl, videoStatus: 'completed', videoGeneratedAt, videoModel: modelToUse } : p));
    } catch (error: any) {
      setErrorMsg(error?.message || "تعذر إكمال توليد الفيديو.");
      const isDbQuota = error.message?.includes('quota') || error.message?.includes('resource-exhausted');
      if (!isDbQuota) {
        try {
          await updateDoc(doc(db, 'posts', post.id), { videoStatus: 'failed' });
        } catch (_e) {}
      }
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, videoStatus: 'failed' } : p));
    } finally {
      setGeneratingVideoId(null);
    }
  };

  const handleDownload = async (item: LibraryItem) => {
    const url = item.mediaType === 'video' ? item.post.videoUrl : item.post.imageUrl;
    if (!url) return;

    try {
      let response;
      if (url.includes('googleapis.com')) {
        const userApiKey = await getUserApiKey();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (userApiKey) headers['x-user-api-key'] = userApiKey;

        response = await apiFetch('/api/proxy-video', {
          method: 'POST',
          headers,
          body: JSON.stringify({ url })
        });
      } else {
        response = await fetch(url);
      }

      if (!response.ok) throw new Error(`Failed to fetch: ${response.status}`);

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `media-${item.post.id}.${item.mediaType === 'video' ? 'mp4' : 'jpg'}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  const handleBulkDownload = async () => {
    if (selectedPosts.length === 0) return;
    setIsDownloading(true);
    const itemsToDownload = libraryItems.filter(item => selectedPosts.includes(item.id));

    for (const item of itemsToDownload) {
      await handleDownload(item);
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    setSelectedPosts([]);
    setIsDownloading(false);
  };

  const togglePostSelection = (itemId: string) => {
    if (selectedPosts.includes(itemId)) {
      setSelectedPosts(selectedPosts.filter(id => id !== itemId));
    } else {
      setSelectedPosts([...selectedPosts, itemId]);
    }
  };

  type LibraryItem = {
    id: string;
    post: Post;
    mediaType: 'image' | 'video';
  };

  const originalLibraryItems: LibraryItem[] = filteredPosts.flatMap(post => {
    const items: LibraryItem[] = [];
    items.push({ id: `${post.id}-image`, post, mediaType: 'image' });
    if (post.type === 'video' || post.videoUrl || post.videoPrompt || (post.videoStatus && post.videoStatus !== 'pending')) {
      items.push({ id: `${post.id}-video`, post, mediaType: 'video' });
    }
    return items;
  });

  const parseDateMs = (val: any): number => {
    if (!val) return 0;
    if (typeof val === 'string') return new Date(val).getTime() || 0;
    if (val && typeof val.toDate === 'function') return val.toDate().getTime() || 0;
    if (val && typeof val.seconds === 'number') return val.seconds * 1000;
    const t = new Date(val).getTime();
    return isNaN(t) ? 0 : t;
  };

  const getItemGenerationTimestamp = (item: LibraryItem): string => {
    if (item.mediaType === 'video') {
      return item.post.videoGeneratedAt || item.post.createdAt;
    }
    return item.post.imageGeneratedAt || item.post.createdAt;
  };

  const formatGenerationDateTime = (val: any): string => {
    const ms = parseDateMs(val);
    if (!ms) return 'غير محدد';
    const d = new Date(ms);
    const datePart = d.toLocaleDateString('ar-SA', { year: 'numeric', month: 'short', day: 'numeric' });
    const timePart = d.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
    return `${datePart} • ${timePart}`;
  };

  const libraryItems = originalLibraryItems
    .filter(item => filterType === 'all' || item.mediaType === filterType)
    .sort((a, b) => {
      if (sortOrder === 'rating_desc') {
        const rA = a.mediaType === 'video' ? (a.post.videoRating || 0) : (a.post.imageRating || 0);
        const rB = b.mediaType === 'video' ? (b.post.videoRating || 0) : (b.post.imageRating || 0);
        if (rB !== rA) return rB - rA;
      }
      if (sortOrder === 'video_desc') {
        const vA = a.mediaType === 'video' && a.post.videoGeneratedAt ? parseDateMs(a.post.videoGeneratedAt) : 0;
        const vB = b.mediaType === 'video' && b.post.videoGeneratedAt ? parseDateMs(b.post.videoGeneratedAt) : 0;
        if (vB !== vA) return vB - vA;
      }
      if (sortOrder === 'created_desc') {
        return parseDateMs(b.post.createdAt) - parseDateMs(a.post.createdAt);
      }
      const dateA = parseDateMs(getItemGenerationTimestamp(a));
      const dateB = parseDateMs(getItemGenerationTimestamp(b));
      return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
    });

  const toggleAllSelection = () => {
    if (selectedPosts.length === libraryItems.length) {
      setSelectedPosts([]);
    } else {
      setSelectedPosts(libraryItems.map(item => item.id));
    }
  };

  // Unique templates used in posts for quick filtering
  const usedTemplateOptions = Array.from(
    new Set(
      posts
        .map(p => p.templateName || getPostTemplateDisplay(p)?.name)
        .filter(Boolean) as string[]
    )
  );

  return (
    <div className="max-w-7xl mx-auto space-y-8" dir="rtl">
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">مكتبة المحتوى وتقييم القوالب</h1>
          <p className="text-slate-500 mt-2">إدارة المخرجات، تقييم الصور الافتتاحية والفيديوهات بشكل مستقل، وتبديل القوالب بأمان</p>
        </div>
        <div className="flex items-center gap-3">
          {selectedPosts.length > 0 && (
            <button
              onClick={handleBulkDownload}
              disabled={isDownloading}
              className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-emerald-700 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isDownloading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
              <span>تحميل المحدد ({selectedPosts.length})</span>
            </button>
          )}
          <button
            onClick={fetchPosts}
            className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-xl font-medium hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RefreshCw size={18} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3.5 rounded-2xl flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={18} className="text-red-600 shrink-0" />
            <span className="font-bold text-sm">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-400 hover:text-red-700 p-1 rounded-lg cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Filters and Search */}
      <div className="bg-[#f0f1f3] p-6 rounded-[2rem] border border-slate-200 shadow-[inset_0_2px_4px_rgba(0,0,0,0.05)] flex flex-col lg:flex-row gap-4 items-center justify-between">
        <div className="flex items-center gap-3 w-full lg:w-auto overflow-x-auto pb-2 lg:pb-0">
          <button
            onClick={toggleAllSelection}
            className="flex items-center gap-2 bg-white border border-white text-slate-700 px-4 py-2.5 rounded-2xl text-sm font-bold shadow-sm hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
          >
            <CheckSquare size={18} className={selectedPosts.length === libraryItems.length && libraryItems.length > 0 ? "text-emerald-600" : "text-slate-400"} />
            <span>تحديد الكل</span>
          </button>

          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الوسائط (صور + فيديو)</option>
              <option value="image">الصور الافتتاحية فقط (T=0)</option>
              <option value="video">الفيديوهات فقط</option>
            </select>
          </div>

          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <Layers size={16} className="text-emerald-600" />
            <select
              value={filterTemplate}
              onChange={(e) => setFilterTemplate(e.target.value)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer max-w-[180px]"
            >
              <option value="all">كل القوالب</option>
              {usedTemplateOptions.map(tplName => (
                <option key={tplName} value={tplName}>{tplName}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <Filter size={18} className="text-slate-400" />
            <select
              value={filterPlatform}
              onChange={(e) => setFilterPlatform(e.target.value)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الأبعاد</option>
              <option value="9:16">9:16 (عامودي)</option>
              <option value="1:1">1:1 (مربع)</option>
              <option value="16:9">16:9 (أفقي)</option>
            </select>
          </div>

          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <Clock size={16} className="text-emerald-600" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as any)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="desc">الأحدث توليداً</option>
              <option value="asc">الأقدم توليداً</option>
              <option value="rating_desc">الأعلى تقييماً (★)</option>
              <option value="video_desc">الأحدث توليداً للفيديو</option>
              <option value="created_desc">تاريخ إنشاء الحملة</option>
            </select>
          </div>
        </div>

        <div className="relative w-full lg:w-80 order-first lg:order-last">
          <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input
            type="text"
            placeholder="ابحث بالفكرة أو اسم القالب..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-4 pr-12 py-3 bg-white border border-white rounded-2xl shadow-sm focus:ring-4 focus:ring-emerald-500/10 outline-none transition-all font-medium text-slate-800"
          />
        </div>
      </div>

      {/* Content Grid */}
      {loading ? (
        <div className="flex justify-center items-center py-20">
          <Loader2 className="animate-spin text-emerald-600" size={40} />
        </div>
      ) : libraryItems.length === 0 ? (
        <div className="bg-white rounded-[3rem] border border-slate-100 p-24 text-center shadow-sm flex flex-col items-center">
          <div className="w-24 h-24 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-8 text-slate-200">
            <ImageIcon size={48} />
          </div>
          <h3 className="text-4xl font-black text-slate-800 mb-4">لا يوجد محتوى</h3>
          <p className="text-xl text-slate-400 font-medium max-w-lg mx-auto">لم يتم العثور على أي منشورات تطابق معايير البحث.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          <AnimatePresence>
            {libraryItems.map((item) => {
              const { id, post, mediaType } = item;
              const isVideo = mediaType === 'video';
              const activeRating = isVideo ? (post.videoRating || 0) : (post.imageRating || 0);
              const activeFeedback = isVideo ? post.videoFeedback : post.imageFeedback;
              const activeTags = isVideo ? (post.videoFeedbackTags || []) : (post.imageFeedbackTags || []);
              const tplDisplay = getPostTemplateDisplay(post);

              return (
                <motion.div
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  key={id}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all group flex flex-col justify-between"
                >
                  <div>
                    {/* Media Preview */}
                    <div className="relative aspect-[4/5] bg-slate-100 overflow-hidden">
                      <div className="absolute top-3 right-3 z-20">
                        <input
                          type="checkbox"
                          checked={selectedPosts.includes(id)}
                          onChange={() => togglePostSelection(id)}
                          className="w-5 h-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shadow-sm"
                        />
                      </div>

                      {mediaType === 'video' ? (
                        <div className="relative w-full h-full bg-slate-900 flex flex-col items-center justify-center text-center p-4">
                          {post.videoStatus === 'generating' || generatingVideoId === post.id ? (
                            <>
                              <Loader2 className="animate-spin text-emerald-500 mb-3" size={32} />
                              <span className="text-white font-medium text-sm">جاري توليد الفيديو...</span>
                              <span className="text-slate-400 text-xs mt-2">قد يستغرق هذا بضع دقائق</span>
                            </>
                          ) : post.videoStatus === 'completed' && post.videoUrl ? (
                            <VideoPlayer
                              src={post.videoUrl}
                              className="w-full h-full object-cover absolute inset-0"
                            />
                          ) : post.videoStatus === 'failed' ? (
                            <>
                              <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mb-3">
                                <Wand2 className="text-red-400" size={24} />
                              </div>
                              <span className="text-white font-medium text-sm mb-2">فشل توليد الفيديو</span>
                              <button
                                onClick={() => handleGenerateVideo(post)}
                                className="bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer"
                              >
                                إعادة المحاولة
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="w-12 h-12 bg-white/10 rounded-full flex items-center justify-center mb-3">
                                <Video className="text-white/70" size={24} />
                              </div>
                              <span className="text-white font-medium text-sm mb-3">فيديو جاهز للتوليد</span>
                              <button
                                onClick={() => handleGenerateVideo(post)}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer"
                              >
                                <Wand2 size={16} />
                                توليد الآن
                              </button>
                            </>
                          )}
                        </div>
                      ) : post.imageUrl ? (
                        <div className="relative w-full h-full">
                          <img
                            src={post.imageUrl}
                            alt={post.idea}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                          {post.videoPrompt && post.videoStatus === 'pending' && (
                            <div className="absolute bottom-4 left-0 right-0 flex justify-center z-20">
                              <button
                                onClick={() => handleGenerateVideo(post)}
                                className="bg-black/60 hover:bg-black/80 backdrop-blur-md text-white px-5 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-2 border border-white/20 shadow-lg cursor-pointer"
                              >
                                <Play size={14} className="fill-white" />
                                توليد الفيديو
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <ImageIcon size={48} />
                        </div>
                      )}

                      <div className="absolute top-3 right-10 flex gap-2 z-10">
                        <span className="bg-white/90 backdrop-blur-sm text-slate-800 text-xs font-bold px-2.5 py-1 rounded-lg shadow-sm">
                          {post.platform}
                        </span>
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-lg shadow-sm backdrop-blur-sm ${
                          post.status === 'published' ? 'bg-emerald-500/90 text-white' :
                          post.status === 'scheduled' ? 'bg-blue-500/90 text-white' :
                          'bg-slate-800/90 text-white'
                        }`}>
                          {getStatusLabel(post.status)}
                        </span>
                      </div>

                      {/* Context Menu */}
                      <div className="absolute top-3 left-3 z-20">
                        <button
                          onClick={() => setActiveMenu(activeMenu === id ? null : id)}
                          className="w-8 h-8 bg-white/90 backdrop-blur-sm rounded-lg flex items-center justify-center text-slate-700 hover:bg-white shadow-sm transition-colors cursor-pointer"
                        >
                          <MoreVertical size={16} />
                        </button>

                        <AnimatePresence>
                          {activeMenu === id && (
                            <motion.div
                              initial={{ opacity: 0, y: -10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -10 }}
                              className="absolute left-0 top-10 w-48 bg-white rounded-xl shadow-xl border border-slate-100 py-1 z-30"
                            >
                              <button
                                onClick={() => {
                                  setEditingItem(item);
                                  setTemplateChangedInModal(false);
                                  setSelectedVideoModel(inferVideoModelFromPost(post));
                                  setIsEditingModalOpen(true);
                                  setActiveMenu(null);
                                }}
                                className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Edit3 size={14} /> تعديل / تبديل القالب
                              </button>
                              <button
                                onClick={() => {
                                  openFeedbackModal(item);
                                  setActiveMenu(null);
                                }}
                                className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <MessageSquarePlus size={14} /> تقييم وملاحظات الجودة
                              </button>
                              <button
                                onClick={() => { setReschedulingPost(post); setActiveMenu(null); }}
                                className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <CalendarIcon size={14} /> إعادة جدولة
                              </button>
                              <button
                                onClick={() => { handleDownload(item); setActiveMenu(null); }}
                                className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Download size={14} /> تحميل
                              </button>
                              <div className="h-px bg-slate-100 my-1"></div>
                              <button
                                onClick={() => handleDeleteClick(post.id)}
                                className="w-full px-4 py-2 text-right text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 size={14} /> حذف
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* Content Details */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          isVideo ? 'bg-purple-50 text-purple-800 border border-purple-200' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {isVideo ? 'فيديو متحرك' : 'صورة افتتاحية (T=0)'}
                        </span>
                        {(post.videoModel || isVideo || post.videoPrompt) && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {isSeedanceVideoModel(inferVideoModelFromPost(post)) ? 'Seedance 2.5' : 'Omni Flash 1.2'}
                          </span>
                        )}
                      </div>

                      {/* Template Badge */}
                      {tplDisplay && (
                        <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg text-[11px] text-slate-700">
                          <Layers size={12} className="text-emerald-600 shrink-0" />
                          {tplDisplay.code && (
                            <span className="font-mono font-bold bg-slate-800 text-white px-1.5 py-0.2 rounded text-[10px]">
                              {tplDisplay.code}
                            </span>
                          )}
                          <span className="font-bold truncate" title={tplDisplay.name}>{tplDisplay.name}</span>
                        </div>
                      )}

                      <h3 className="font-bold text-slate-800 text-sm line-clamp-2 break-words" title={post.idea}>
                        {post.idea}
                      </h3>

                      {/* Generation Date & Time */}
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100 font-mono tabular-nums">
                        <Clock size={13} className="text-emerald-600 shrink-0" />
                        <span className="truncate" title="وقت وتاريخ التوليد">
                          {isVideo
                            ? (post.videoGeneratedAt
                                ? `توليد الفيديو: ${formatGenerationDateTime(post.videoGeneratedAt)}`
                                : `الإنشاء: ${formatGenerationDateTime(post.createdAt)}`)
                            : `توليد الصورة: ${formatGenerationDateTime(post.imageGeneratedAt || post.createdAt)}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Separate Asset Rating & Feedback Bar (Image vs Video) */}
                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-600">
                        {isVideo ? 'تقييم الفيديو:' : 'تقييم الصورة (T=0):'}
                      </span>
                      <div className="flex items-center gap-0.5" dir="ltr">
                        {[1, 2, 3, 4, 5].map(star => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => handleQuickRate(item, star)}
                            title={`${star} نجوم`}
                            className="p-0.5 hover:scale-110 transition-transform cursor-pointer"
                          >
                            <Star
                              size={15}
                              className={star <= activeRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-amber-300'}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    {(activeFeedback || activeTags.length > 0) && (
                      <div className="text-[11px] bg-white border border-slate-200 rounded-lg p-2 space-y-1">
                        {activeTags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {activeTags.map(tagId => {
                              const tagObj = [...IMAGE_FEEDBACK_TAGS, ...VIDEO_FEEDBACK_TAGS].find(t => t.id === tagId);
                              return (
                                <span key={tagId} className="px-1.5 py-0.2 bg-amber-50 text-amber-800 border border-amber-200 rounded text-[10px] font-semibold">
                                  {tagObj?.label || tagId}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        {activeFeedback && (
                          <p className="text-slate-600 line-clamp-2">{activeFeedback}</p>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => openFeedbackModal(item)}
                      className="w-full py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageSquarePlus size={13} className="text-emerald-600" />
                      <span>{activeFeedback || activeTags.length > 0 ? 'تعديل الملاحظات التشخيصية' : 'إضافة تعليق / وسوم جودة'}</span>
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Modals */}
      <AnimatePresence>
        {/* Separate Asset Rating & Diagnostic Feedback Modal */}
        {feedbackModalItem && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
              dir="rtl"
            >
              <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {feedbackModalItem.mediaType === 'video' ? 'تقييم وملاحظات الفيديو المتحرك' : 'تقييم وملاحظات الصورة الافتتاحية (T=0)'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    يتم ربط هذا التقييم مباشرة بالقالب ({getPostTemplateDisplay(feedbackModalItem.post)?.name || 'القالب المستخدم'}) لتغذية محرك تحسين القوالب
                  </p>
                </div>
                <button
                  onClick={() => setFeedbackModalItem(null)}
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-5">
                {/* Star Selector */}
                <div className="flex flex-col items-center bg-slate-50 p-4 rounded-xl border border-slate-200/70">
                  <span className="text-xs font-bold text-slate-600 mb-2">التقييم العام للمخرج (1 إلى 5 نجوم)</span>
                  <div className="flex items-center gap-2" dir="ltr">
                    {[1, 2, 3, 4, 5].map(star => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFeedbackRating(star)}
                        className="p-1 hover:scale-110 transition-transform cursor-pointer"
                      >
                        <Star
                          size={28}
                          className={star <= feedbackRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Diagnostic Tags */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    وسوم التشخيص السريع (تُستخدم لتحليل أداء القالب):
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(feedbackModalItem.mediaType === 'video' ? VIDEO_FEEDBACK_TAGS : IMAGE_FEEDBACK_TAGS).map(tag => {
                      const active = feedbackTags.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() =>
                            setFeedbackTags(prev =>
                              prev.includes(tag.id) ? prev.filter(t => t !== tag.id) : [...prev, tag.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                            active
                              ? 'bg-amber-50 border-amber-400 text-amber-900 shadow-xs'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span>{tag.label}</span>
                          {active && <CheckCircle2 size={13} className="text-amber-600" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Free-form Comment */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ملاحظات تفصيلية حول جودة التوليد أو التزام القالب:
                  </label>
                  <textarea
                    value={feedbackComment}
                    onChange={(e) => setFeedbackComment(e.target.value)}
                    placeholder={
                      feedbackModalItem.mediaType === 'video'
                        ? 'مثال: حركة فتح العلبة ممتازة في أول ثانيتين لكن ملمس المقشر في الثانية 00:06 يحتاج كثافة أعلى...'
                        : 'مثال: إضاءة العبوة ممتازة وتفاصيل الملصق واضحة جداً...'
                    }
                    className="w-full px-4 py-3 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px]"
                  />
                </div>

                {/* Roadmap Future Feature Notice (RM-04 Multimodal Quality Analysis) */}
                <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-between gap-3 opacity-85">
                  <div className="flex items-start gap-2.5">
                    <Lock size={16} className="text-slate-500 mt-0.5 shrink-0" />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-800">فحص الجودة متعدد الوسائط بالذكاء الاصطناعي (Multimodal Audit)</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                          قريباً — خارطة الطريق (RM-04)
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        يتم حفظ تقييماتك وملاحظاتك الحالية في قاعدة البيانات لتغذية وكيل الفحص والتحسين التلقائي للقوالب في المرحلة القادمة.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setFeedbackModalItem(null)}
                  className="px-5 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isSavingFeedback}
                  onClick={handleSaveFeedbackModal}
                  className="px-6 py-2 rounded-xl text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSavingFeedback && <Loader2 size={15} className="animate-spin" />}
                  <span>حفظ التقييم والملاحظات</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {deletingPostId && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100">
                <h2 className="text-xl font-bold text-slate-800">تأكيد الحذف</h2>
              </div>
              <div className="p-6">
                <p className="text-slate-600">هل أنت متأكد من حذف هذا المحتوى؟ لا يمكن التراجع عن هذا الإجراء.</p>
              </div>
              <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50">
                <button
                  onClick={() => setDeletingPostId(null)}
                  className="px-6 py-2 text-slate-600 font-medium hover:bg-slate-200 rounded-xl transition-colors"
                >
                  إلغاء
                </button>
                <button
                  onClick={confirmDelete}
                  className="px-6 py-2 bg-red-600 text-white font-medium hover:bg-red-700 rounded-xl transition-colors"
                >
                  حذف
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isEditingModalOpen && editingItem && editingItem.post && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-[2rem] shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col md:flex-row max-h-[92vh]"
            >
              {/* Left Side: Preview or Current Image */}
              <div className="md:w-2/5 bg-slate-50 border-l border-slate-100 relative p-6 flex flex-col items-center justify-center">
                <div className="text-center mb-4">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">المحتوى الحالي</span>
                </div>
                <div className="relative aspect-[9/16] w-full max-w-[260px] rounded-2xl overflow-hidden shadow-2xl ring-8 ring-white">
                  {editingItem.mediaType === 'image' ? (
                    <img
                      src={editingItem.post.imageUrl}
                      className="w-full h-full object-cover"
                      alt="Preview"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <VideoPlayer
                      src={editingItem.post.videoUrl || ''}
                      className="w-full h-full object-cover"
                    />
                  )}
                  {(isRegenerating || isAdaptingTemplateInModal) && (
                    <div className="absolute inset-0 bg-emerald-600/30 backdrop-blur-sm flex flex-col items-center justify-center text-white p-4">
                      <Loader2 className="animate-spin mb-4" size={48} />
                      <p className="font-bold text-center text-sm">
                        {isAdaptingTemplateInModal ? 'جاري تكييف القالب الجديد للصورة والفيديو معاً...' : 'جاري استبدال المحتوى بالنسخة الجديدة...'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="mt-5 w-full space-y-3">
                  <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm">
                    <div className="flex items-center gap-2 mb-1">
                      <Layers size={14} className="text-emerald-600" />
                      <span className="text-xs font-bold text-slate-500">القالب المرتبط</span>
                    </div>
                    <p className="text-xs text-slate-800 font-bold leading-relaxed">
                      {editingItem.post.templateCode ? `[${editingItem.post.templateCode}] ` : ''}
                      {editingItem.post.templateName || getPostTemplateDisplay(editingItem.post)?.name || editingItem.post.idea}
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Side: Inputs */}
              <div className="md:w-3/5 flex flex-col max-h-[92vh]">
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 leading-tight">تعديل المحتوى أو تطبيق قالب جديد</h2>
                    <p className="text-slate-500 text-xs mt-1">عند تغيير القالب يتم تحديث مطالبة الصورة الافتتاحية والفيديو معاً لضمان التطابق البصري التام</p>
                  </div>
                  <button
                    onClick={() => { setIsEditingModalOpen(false); setEditingItem({} as any); setTemplateChangedInModal(false); }}
                    className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-all cursor-pointer"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar flex-1">
                  {/* Apply New Template from Library Box */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Sparkles size={15} className="text-emerald-600" />
                        <span>تطبيق قالب جديد من المكتبة (Image + Video Coupled):</span>
                      </label>
                      <select
                        disabled={isAdaptingTemplateInModal || isRegenerating}
                        value={editingItem.post.templateId || ''}
                        onChange={(e) => handleApplyNewTemplateInModal(e.target.value)}
                        className="px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer max-w-xs"
                      >
                        <option value="">اختر قالباً لتطبيقه على هذا المنتج...</option>
                        {templates.map(tpl => (
                          <option key={tpl.id} value={tpl.id}>
                            [{tpl.templateCode}] {tpl.name} ({tpl.modelPipeline === 'seedance-2.5' ? 'Seedance 2.5' : 'Omni'})
                          </option>
                        ))}
                      </select>
                    </div>

                    {templateChangedInModal && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
                        <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold block">حماية الترابط بين الصورة الافتتاحية والفيديو (Strict Coupling Active):</span>
                          <span>
                            تم تكييف كلٍ من مطالبة الصورة الافتتاحية (T=0) ومطالبة الفيديو وفق القالب الجديد. نظراً لأن الفيديو يعتمد كلياً على الإطار الأول (T=0)، يجب توليد الصورة الافتتاحية الجديدة أولاً قبل توليد الفيديو.
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Image Edit Logic */}
                  {editingItem.mediaType === 'image' && (
                    <div className="space-y-6">
                      <div className="flex bg-slate-100 p-1 rounded-2xl w-full">
                        <button
                          type="button"
                          disabled={templateChangedInModal}
                          onClick={() => setEditTab('image_nano')}
                          className={`flex-1 text-xs font-bold py-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-40 ${editTab === 'image_nano' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          تعديل تفاصيل الصورة
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditTab('image_prompt')}
                          className={`flex-1 text-xs font-bold py-2.5 rounded-xl transition-all cursor-pointer ${editTab === 'image_prompt' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          مطالبة الصورة (T=0)
                        </button>
                        <button
                          type="button"
                          disabled={templateChangedInModal}
                          title={templateChangedInModal ? 'يجب توليد الصورة الافتتاحية الجديدة أولاً عند تغيير القالب' : ''}
                          onClick={() => setEditTab('video_prompt')}
                          className={`flex-1 text-xs font-bold py-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${editTab === 'video_prompt' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          مطالبة ونموذج الفيديو
                        </button>
                      </div>

                      {editTab === 'image_nano' && !templateChangedInModal && (
                        <div className="space-y-4">
                          <div className="p-5 bg-emerald-50/50 rounded-[1.5rem] border border-emerald-100/50 space-y-3">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center text-emerald-600">
                                <RefreshCw size={18} />
                              </div>
                              <div>
                                <h3 className="font-bold text-emerald-900 text-sm">تعديل الصورة الذكي (Nano Banana 2)</h3>
                                <p className="text-xs text-emerald-600/80">استخدم الصورة الحالية كمرجع واطلب تغييرات محددة دون تغيير وضعية المنتج.</p>
                              </div>
                            </div>
                            <textarea
                              value={editingItem.editInstruction || ''}
                              onChange={(e) => setEditingItem({ ...editingItem, editInstruction: e.target.value })}
                              className="w-full px-4 py-3 border border-emerald-200/50 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[90px] text-sm bg-white"
                              placeholder="مثال: أضف رغوة كثيفة حول المنتج، أو قم بتغيير لون الخلفية..."
                            />
                          </div>
                        </div>
                      )}

                      {editTab === 'image_prompt' && (
                        <div className="space-y-4">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                                <ImageIcon size={15} className="text-slate-400" />
                                مطالبة الصورة الافتتاحية (Image Prompt — T=0)
                              </label>
                            </div>
                            <textarea
                              value={editingItem.post.imagePrompt || ''}
                              onChange={(e) => setEditingItem({
                                ...editingItem,
                                post: { ...editingItem.post, imagePrompt: e.target.value }
                              })}
                              className="w-full px-4 py-3 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[110px] font-mono text-xs bg-slate-50/30"
                              dir="ltr"
                            />
                          </div>

                          {templateChangedInModal && (
                            <div className="space-y-2">
                              <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                                <Video size={15} className="text-slate-400" />
                                مطالبة الفيديو المحدثة تلقائياً مع القالب (Video Prompt)
                              </label>
                              <textarea
                                value={editingItem.post.videoPrompt || ''}
                                onChange={(e) => setEditingItem({
                                  ...editingItem,
                                  post: { ...editingItem.post, videoPrompt: e.target.value }
                                })}
                                className="w-full px-4 py-3 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[110px] font-mono text-xs bg-slate-50/30"
                                dir="ltr"
                              />
                            </div>
                          )}

                          <div className="space-y-2">
                            <label className="text-xs font-bold text-slate-700">نموذج توليد الصور</label>
                            <select
                              value={selectedImageModel}
                              onChange={(e) => setSelectedImageModel(e.target.value)}
                              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl outline-none text-sm font-medium"
                            >
                              {IMAGE_MODELS.map(m => (
                                <option key={m.id} value={m.id}>{m.name}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {editTab === 'video_prompt' && !templateChangedInModal && (
                        <div className="space-y-4">
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                              <Video size={15} className="text-slate-400" />
                              مطالبة تحريك الفيديو (Video Prompt)
                            </label>
                            <textarea
                              value={editingItem.post.videoPrompt || ''}
                              onChange={(e) => setEditingItem({
                                ...editingItem,
                                post: { ...editingItem.post, videoPrompt: e.target.value }
                              })}
                              className="w-full px-4 py-3 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[160px] font-mono text-xs bg-slate-50/30"
                              dir="ltr"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-xs font-bold text-slate-700">نموذج توليد الفيديو</label>
                            <select
                              value={selectedVideoModel}
                              onChange={(e) => setSelectedVideoModel(e.target.value)}
                              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl outline-none text-sm font-medium"
                            >
                              {VIDEO_MODELS.map(m => (
                                <option key={m.id} value={m.id}>{m.name}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Video Edit Logic */}
                  {editingItem.mediaType === 'video' && (
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                          <Video size={15} className="text-slate-400" />
                          مطالبة تحريك الفيديو (Motion Prompt — مرتبطة بالصورة الافتتاحية الحالية)
                        </label>
                        <textarea
                          value={editingItem.post.videoPrompt || ''}
                          onChange={(e) => setEditingItem({
                            ...editingItem,
                            post: { ...editingItem.post, videoPrompt: e.target.value }
                          })}
                          className="w-full px-4 py-3 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[180px] font-mono text-xs bg-slate-50/30"
                          dir="ltr"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-700">نموذج توليد الفيديو</label>
                        <select
                          value={selectedVideoModel}
                          onChange={(e) => setSelectedVideoModel(e.target.value)}
                          className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl outline-none text-sm font-medium"
                        >
                          {VIDEO_MODELS.map(m => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-6 border-t border-slate-100 flex flex-wrap justify-end items-center gap-4 bg-white">
                  <div className="flex items-center gap-3 bg-slate-50 px-4 py-2 rounded-xl border border-slate-100 ml-auto">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveAsCopy}
                        onChange={(e) => setSaveAsCopy(e.target.checked)}
                        className="w-4 h-4 text-emerald-600 rounded"
                      />
                      <span className="text-xs font-bold text-slate-700">حفظ كنسخة جديدة</span>
                    </label>
                  </div>

                  <button
                    onClick={() => { setIsEditingModalOpen(false); setEditingItem({} as any); setTemplateChangedInModal(false); }}
                    disabled={isRegenerating}
                    className="px-6 py-3 text-slate-600 font-bold hover:bg-slate-50 rounded-2xl transition-all disabled:opacity-50 text-sm cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    onClick={handleUpdatePost}
                    disabled={isRegenerating || isAdaptingTemplateInModal}
                    className="px-8 py-3 bg-emerald-600 text-white font-bold hover:bg-emerald-700 rounded-2xl shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer"
                  >
                    {isRegenerating ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        <span>جاري التوليد...</span>
                      </>
                    ) : (
                      <>
                        <Wand2 size={18} />
                        <span>
                          {templateChangedInModal
                            ? 'توليد الصورة الافتتاحية للقالب الجديد (T=0)'
                            : editingItem.mediaType === 'image' && editTab === 'video_prompt'
                            ? 'حفظ وبدء توليد الفيديو'
                            : editingItem.mediaType === 'image'
                            ? 'إعادة توليد الصورة الافتتاحية'
                            : 'حفظ وإعادة توليد الفيديو'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {reschedulingPost && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100">
                <h2 className="text-xl font-bold text-slate-800">إعادة جدولة المحتوى</h2>
              </div>
              <div className="p-6">
                <label className="block text-sm font-medium text-slate-700 mb-2">تاريخ ووقت النشر الجديد</label>
                <input
                  type="datetime-local"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
              <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50">
                <button
                  onClick={() => setReschedulingPost(null)}
                  className="px-6 py-2 text-slate-600 font-medium hover:bg-slate-200 rounded-xl transition-colors"
                >
                  إلغاء
                </button>
                <button
                  onClick={handleReschedule}
                  disabled={!newDate}
                  className="px-6 py-2 bg-emerald-600 text-white font-medium hover:bg-emerald-700 rounded-xl transition-colors disabled:opacity-50"
                >
                  تأكيد الجدولة
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
