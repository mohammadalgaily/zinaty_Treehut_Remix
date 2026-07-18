import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, orderBy, where, deleteDoc, doc, updateDoc, addDoc, getDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateVideo, generateImage, getUserApiKey } from '../lib/gemini';
import { IMAGE_MODELS, VIDEO_MODELS } from '../lib/constants';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Filter, Calendar as CalendarIcon, MoreVertical, Trash2, Edit3, ExternalLink, Image as ImageIcon, Video, Play, Pause, RefreshCw, Loader2, Wand2, Download, CheckSquare } from 'lucide-react';
import VideoPlayer from '../components/VideoPlayer';

interface Post {
  id: string;
  campaignId: string;
  productId: string;
  platform: string;
  type: string;
  idea: string;
  scenario?: string;
  script?: string;
  imagePrompt?: string;
  imageUrl?: string;
  videoPrompt?: string;
  videoUrl?: string;
  videoStatus?: 'pending' | 'generating' | 'completed' | 'failed';
  videoModel?: string;
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  scheduledDate?: string;
  createdAt: string;
}

export default function ContentLibrary() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPlatform, setFilterPlatform] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [activeMenu, setActiveMenu] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<LibraryItem & { editInstruction?: string }>({} as any);
  const [isEditingModalOpen, setIsEditingModalOpen] = useState(false);
  const [editTab, setEditTab] = useState<'image_nano' | 'image_prompt' | 'video_prompt'>('image_nano');
  const [saveAsCopy, setSaveAsCopy] = useState(false);
  const [reschedulingPost, setReschedulingPost] = useState<Post | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [generatingVideoId, setGeneratingVideoId] = useState<string | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedPosts, setSelectedPosts] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);

  const [selectedImageModel, setSelectedImageModel] = useState<string>('');
  const [selectedVideoModel, setSelectedVideoModel] = useState<string>('');

  useEffect(() => {
    const fetchGlobalDefaults = async () => {
      try {
        const settingsDoc = await getDoc(doc(db, 'settings', 'ai_models'));
        if (settingsDoc.exists()) {
          const settings = settingsDoc.data();
          if (settings.defaultImageModel) setSelectedImageModel(settings.defaultImageModel);
          if (settings.defaultVideoModel) setSelectedVideoModel(settings.defaultVideoModel);
        }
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
      const fetchedPosts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
      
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
      if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
        alert("لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.");
      } else {
        try {
          handleFirestoreError(error, OperationType.DELETE, `posts/${deletingPostId}`);
        } catch (e) {
          console.error(e);
        }
      }
    } finally {
      setDeletingPostId(null);
    }
  };

  const filteredPosts = posts.filter(post => {
    const matchesSearch = post.idea?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          post.script?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesPlatform = filterPlatform === 'all' || post.platform === filterPlatform;
    const matchesStatus = filterStatus === 'all' || post.status === filterStatus;
    
    return matchesSearch && matchesPlatform && matchesStatus;
  });

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'published': return 'bg-emerald-100 text-emerald-800';
      case 'scheduled': return 'bg-blue-100 text-blue-800';
      case 'draft': return 'bg-slate-100 text-slate-800';
      case 'failed': return 'bg-red-100 text-red-800';
      default: return 'bg-slate-100 text-slate-800';
    }
  };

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
        videoPrompt: editingItem.post.videoPrompt,
        createdAt: new Date().toISOString()
      };
      
      if (editingItem.mediaType === 'image') {
        if (editTab === 'video_prompt') {
          // If the user is only editing the video prompt / model from the image item, we don't regenerate the image.
          // We simply save the updated prompt to the post, so when generated, it uses the new prompt.
          const generalUpdates: Partial<Post> = { 
            videoPrompt: editingItem.post.videoPrompt, 
            videoModel: selectedVideoModel as any,
            // also allow saving idea, scenario, etc. just in case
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
            setPosts(prev => prev.map(p => p.id === postId ? { ...p, ...generalUpdates } : p));
            
            // Should we also trigger video generation here? Yes, because the user wants to generate the video after editing the prompt.
            const updatedPost = { ...editingItem.post, ...generalUpdates };
            handleGenerateVideo(updatedPost as Post);
          }

        } else {
          // We are generating a new image
          let referenceImageBase64 = undefined;
          
          if (editTab === 'image_nano') {
            // Anchor to current image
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
          } else if (editTab === 'image_prompt') {
            // Anchor to original product image
            if (editingItem.post.productId) {
              const productDoc = await getDoc(doc(db, 'products', editingItem.post.productId));
              if (productDoc.exists()) {
                const productData = productDoc.data();
                referenceImageBase64 = productData.imageUrls?.[0] || productData.imageUrl;
              }
            }
          }

          const promptToUse = editTab === 'image_nano' ? (editingItem.editInstruction || '') : (editingItem.post.imagePrompt || '');
          const newImageUrl = await generateImage(promptToUse, (editingItem.post.platform as any) || "9:16", referenceImageBase64, 3, selectedImageModel);
          
          const imageUpdates: any = {
            ...updates,
            imageUrl: newImageUrl,
            videoStatus: 'pending',
            videoModel: selectedVideoModel,
            videoUrl: null
          };

          if (saveAsCopy) {
            const newPostData = {
              ...editingItem.post,
              ...imageUpdates,
              authorId: auth.currentUser?.uid,
              createdAt: new Date().toISOString(),
              status: 'draft'
            };
            delete (newPostData as any).id;
            const docRef = await addDoc(collection(db, 'posts'), newPostData);
            setPosts(prev => [{ ...newPostData, id: docRef.id } as Post, ...prev]);
          } else {
            await updateDoc(doc(db, 'posts', postId), imageUpdates);
            setPosts(prev => prev.map(p => p.id === postId ? { ...p, ...imageUpdates, videoUrl: undefined } : p));
          }
        }
      } else {
        // Video editing logic: User edits video prompt and we regenerate video
        const videoUpdates: any = {
          ...updates,
          videoModel: selectedVideoModel,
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
      setSaveAsCopy(false); // Reset the toggle
    } catch (error: any) {
      console.error(error);
      alert(error.message || "حدث خطأ أثناء التعديل.");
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
    if (!post.imageUrl || !post.videoPrompt) {
      alert('الصورة الافتتاحية أو وصف الفيديو غير متوفر.');
      return;
    }
    
    setGeneratingVideoId(post.id);
    try {
      await updateDoc(doc(db, 'posts', post.id), { videoStatus: 'generating' });
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, videoStatus: 'generating' } : p));
      
      const modelToUse = post.videoModel || selectedVideoModel || 'gemini-omni-flash-preview';
      const videoUrl = await generateVideo(post.imageUrl, post.videoPrompt, "9:16", 3, modelToUse);
      
      await updateDoc(doc(db, 'posts', post.id), { 
        videoUrl, 
        videoStatus: 'completed' 
      });
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, videoUrl, videoStatus: 'completed' } : p));
    } catch (error: any) {
      console.error("Video generation failed:", error);
      alert(error.message || "حدث خطأ أثناء توليد الفيديو.");
      
      const isDbQuota = error.message?.includes('quota') || error.message?.includes('resource-exhausted');
      if (!isDbQuota) {
        try {
          await updateDoc(doc(db, 'posts', post.id), { videoStatus: 'failed' });
        } catch (e) {
          console.error("Failed to update status to failed:", e);
        }
      }
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, videoStatus: 'failed' } : p));
    } finally {
      setGeneratingVideoId(null);
    }
  };

  const handleDownload = async (item: LibraryItem) => {
    const url = item.mediaType === 'video' ? item.post.videoUrl : item.post.imageUrl;
    if (!url) {
      alert('لا يوجد وسائط للتحميل');
      return;
    }
    
    try {
      let response;
      if (url.includes('googleapis.com')) {
        const userApiKey = await getUserApiKey();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (userApiKey) headers['x-user-api-key'] = userApiKey;
        
        response = await fetch('/api/proxy-video', {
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
      // Fallback to opening in new tab if CORS prevents blob download
      window.open(url, '_blank');
    }
  };

  const handleBulkDownload = async () => {
    if (selectedPosts.length === 0) return;
    setIsDownloading(true);
    const itemsToDownload = libraryItems.filter(item => selectedPosts.includes(item.id));
    
    for (const item of itemsToDownload) {
      await handleDownload(item);
      // Small delay to prevent browser blocking multiple downloads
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
    
    // Always add the image item
    items.push({ id: `${post.id}-image`, post, mediaType: 'image' });
    
    // If it's a video post or has video-related fields, add the video item
    if (post.type === 'video' || post.videoUrl || post.videoPrompt || (post.videoStatus && post.videoStatus !== 'pending')) {
      items.push({ id: `${post.id}-video`, post, mediaType: 'video' });
    }
    
    return items;
  });

  const libraryItems = originalLibraryItems
    .filter(item => filterType === 'all' || item.mediaType === filterType)
    .sort((a, b) => {
      const parseDate = (val: any) => {
        if (!val) return 0;
        if (typeof val === 'string') return new Date(val).getTime() || 0;
        if (val && typeof val.toDate === 'function') return val.toDate().getTime() || 0;
        if (val && typeof val.seconds === 'number') return val.seconds * 1000;
        const t = new Date(val).getTime();
        return isNaN(t) ? 0 : t;
      };
      const dateA = parseDate(a.post.createdAt);
      const dateB = parseDate(b.post.createdAt);
      return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
    });

  const toggleAllSelection = () => {
    if (selectedPosts.length === libraryItems.length) {
      setSelectedPosts([]);
    } else {
      setSelectedPosts(libraryItems.map(item => item.id));
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8" dir="rtl">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">مكتبة المحتوى</h1>
          <p className="text-slate-500 mt-2">إدارة جميع المنشورات والوسائط التي تم إنشاؤها</p>
        </div>
        <div className="flex items-center gap-3">
          {selectedPosts.length > 0 && (
            <button 
              onClick={handleBulkDownload}
              disabled={isDownloading}
              className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-emerald-700 transition-colors disabled:opacity-50"
            >
              {isDownloading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
              <span>تحميل المحدد ({selectedPosts.length})</span>
            </button>
          )}
          <button 
            onClick={fetchPosts}
            className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-xl font-medium hover:bg-slate-50 transition-colors"
          >
            <RefreshCw size={18} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center gap-3">
          <svg className="w-6 h-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span className="font-medium">{errorMsg}</span>
        </div>
      )}

      {/* Filters and Search */}
      <div className="bg-[#f0f1f3] p-6 rounded-[2rem] border border-slate-200 shadow-[inset_0_2px_4px_rgba(0,0,0,0.05)] flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="flex items-center gap-3 w-full md:w-auto overflow-x-auto pb-2 md:pb-0">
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
          
          <button
            onClick={toggleAllSelection}
            className="flex items-center gap-2 bg-white border border-white text-slate-700 px-4 py-2.5 rounded-2xl text-sm font-bold shadow-sm hover:bg-slate-50 transition-colors shrink-0"
          >
            <CheckSquare size={18} className={selectedPosts.length === libraryItems.length && libraryItems.length > 0 ? "text-emerald-600" : "text-slate-400"} />
            <span>تحديد الكل</span>
          </button>
          
          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <select 
              value={filterStatus} 
              onChange={(e) => setFilterStatus(e.target.value)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الحالات</option>
              <option value="draft">مسودة</option>
              <option value="scheduled">مجدول</option>
              <option value="published">منشور</option>
            </select>
          </div>

          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <select 
              value={filterType} 
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الأنواع</option>
              <option value="image">صورة</option>
              <option value="video">فيديو</option>
            </select>
          </div>

          <div className="flex items-center gap-2 bg-white border border-white rounded-2xl px-4 py-2.5 shadow-sm shrink-0">
            <select 
              value={sortOrder} 
              onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc')}
              className="bg-transparent border-none text-sm font-bold text-slate-700 outline-none cursor-pointer"
            >
              <option value="desc">الأحدث أولاً</option>
              <option value="asc">الأقدم أولاً</option>
            </select>
          </div>
        </div>

        <div className="relative w-full md:w-96 order-first md:order-last">
          <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input 
            type="text" 
            placeholder="ابحث في ..." 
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
          <div className="w-24 h-24 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-8 text-slate-200 shadow-[inset_0_2px_4px_rgba(0,0,0,0.02)]">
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
              return (
              <motion.div
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                key={id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all group"
              >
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
                            className="bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors"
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
                            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2"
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
                            className="bg-black/50 hover:bg-black/70 backdrop-blur-md text-white px-5 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-2 border border-white/20 shadow-lg"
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
                      className="w-8 h-8 bg-white/90 backdrop-blur-sm rounded-lg flex items-center justify-center text-slate-700 hover:bg-white shadow-sm transition-colors"
                    >
                      <MoreVertical size={16} />
                    </button>
                    
                    <AnimatePresence>
                      {activeMenu === id && (
                        <motion.div 
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          className="absolute left-0 top-10 w-40 bg-white rounded-xl shadow-xl border border-slate-100 py-1 z-30"
                        >
                          <button 
                            onClick={() => { setEditingItem(item); setIsEditingModalOpen(true); setActiveMenu(null); }}
                            className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                          >
                            <Edit3 size={14} /> تعديل وإعادة توليد
                          </button>
                          <button 
                            onClick={() => { setReschedulingPost(post); setActiveMenu(null); }}
                            className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                          >
                            <CalendarIcon size={14} /> إعادة جدولة
                          </button>
                          <button 
                            onClick={() => { handleDownload(item); setActiveMenu(null); }}
                            className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                          >
                            <Download size={14} /> تحميل
                          </button>
                          <div className="h-px bg-slate-100 my-1"></div>
                          <button 
                            onClick={() => handleDeleteClick(post.id)}
                            className="w-full px-4 py-2 text-right text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                          >
                            <Trash2 size={14} /> حذف
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Content Details */}
                <div className="p-4">
                  <h3 className="font-bold text-slate-800 text-sm line-clamp-2 mb-2 break-words" title={post.idea}>
                    {post.idea}
                  </h3>
                  
                  {post.scheduledDate && (
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-3 bg-slate-50 p-2 rounded-lg">
                      <CalendarIcon size={14} className="text-emerald-600" />
                      <span>{new Date(post.scheduledDate).toLocaleDateString('ar-SA', { 
                        weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' 
                      })}</span>
                    </div>
                  )}
                </div>
              </motion.div>
            )})}
          </AnimatePresence>
        </div>
      )}
      {/* Modals */}
      <AnimatePresence>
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
              className="bg-white rounded-[2rem] shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col md:flex-row max-h-[90vh]"
            >
              {/* Left Side: Preview or Current Image */}
              <div className="md:w-2/5 bg-slate-50 border-l border-slate-100 relative p-6 flex flex-col items-center justify-center">
                <div className="text-center mb-4">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">المحتوى الحالي</span>
                </div>
                <div className="relative aspect-[9/16] w-full max-w-[300px] rounded-2xl overflow-hidden shadow-2xl ring-8 ring-white">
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
                  {isRegenerating && (
                    <div className="absolute inset-0 bg-emerald-600/20 backdrop-blur-sm flex flex-col items-center justify-center text-white p-4">
                      <Loader2 className="animate-spin mb-4" size={48} />
                      <p className="font-bold text-center">جاري استبدال المحتوى بالنسخة الجديدة...</p>
                    </div>
                  )}
                </div>
                
                <div className="mt-6 w-full space-y-4">
                   <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
                      <div className="flex items-center gap-2 mb-1">
                        <ImageIcon size={14} className="text-slate-400" />
                        <span className="text-xs font-bold text-slate-500">الفكرة الأساسية</span>
                      </div>
                      <p className="text-sm text-slate-700 font-medium leading-relaxed">{editingItem.post.idea}</p>
                   </div>
                </div>
              </div>

              {/* Right Side: Inputs */}
              <div className="md:w-3/5 flex flex-col">
                <div className="p-8 border-b border-slate-100 flex justify-between items-center bg-white">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-900 leading-tight">تعديل وتطوير المحتوى</h2>
                    <p className="text-slate-500 text-sm mt-1">قم بتحسين المطالبات أو اطلب تعديلات مباشرة على الصورة</p>
                  </div>
                  <button 
                    onClick={() => { setIsEditingModalOpen(false); setEditingItem({} as any); }}
                    className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-all"
                  >
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="p-8 space-y-8 overflow-y-auto custom-scrollbar">
                  {/* Image Edit Logic */}
                  {editingItem.mediaType === 'image' && (
                    <div className="space-y-6">
                      <div className="flex bg-slate-100 p-1 rounded-2xl w-full">
                        <button
                          onClick={() => setEditTab('image_nano')}
                          className={`flex-1 text-sm font-bold py-2 rounded-xl transition-all ${editTab === 'image_nano' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          تعديل تفاصيل الصورة
                        </button>
                        <button
                          onClick={() => setEditTab('image_prompt')}
                          className={`flex-1 text-sm font-bold py-2 rounded-xl transition-all ${editTab === 'image_prompt' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          إعادة التوليد من الأسطر
                        </button>
                        <button
                          onClick={() => setEditTab('video_prompt')}
                          className={`flex-1 text-sm font-bold py-2 rounded-xl transition-all ${editTab === 'video_prompt' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          مطالبة ونموذج الفيديو
                        </button>
                      </div>

                      {editTab === 'image_nano' && (
                        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                          <div className="p-6 bg-emerald-50/50 rounded-[1.5rem] border border-emerald-100/50 space-y-4">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center text-emerald-600">
                                <RefreshCw size={18} />
                              </div>
                              <div>
                                <h3 className="font-bold text-emerald-900">تعديل الصورة الذكي (Nano Banana 2)</h3>
                                <p className="text-xs text-emerald-600/80">استخدم الصورة الحالية كمرجع واطلب تغييرات محددة دون تغيير الإضاءة أو وضعية المنتج.</p>
                              </div>
                            </div>
                            <textarea 
                              value={editingItem.editInstruction || ''}
                              onChange={(e) => setEditingItem({...editingItem, editInstruction: e.target.value})}
                              className="w-full px-5 py-4 border border-emerald-200/50 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none min-h-[100px] text-sm bg-white placeholder:text-slate-300"
                              placeholder="مثال: أضف رغوة كثيفة حول المنتج، أو قم بتغيير لون الخلفية إلى الأزرق..."
                            />
                          </div>
                        </div>
                      )}

                      {editTab === 'image_prompt' && (
                        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                                <ImageIcon size={16} className="text-slate-400" />
                                مطالبة الصورة (Image Prompt)
                              </label>
                              <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded uppercase">نصي</span>
                            </div>
                            <textarea 
                              value={editingItem.post.imagePrompt || ''}
                              onChange={(e) => setEditingItem({
                                ...editingItem,
                                post: { ...editingItem.post, imagePrompt: e.target.value }
                              })}
                              className="w-full px-5 py-4 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none min-h-[120px] font-mono text-xs bg-slate-50/30"
                              dir="ltr"
                            />
                            <p className="text-xs text-slate-500">سيتم استخدام صورة المنتج الأصلية كمرجع رئيسي (Product Image Reference) لتوليد هذه الصورة الجديدة.</p>
                          </div>
                          
                          <div className="space-y-3">
                            <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                              <ImageIcon size={16} className="text-slate-400" />
                              نموذج توليد الصور
                            </label>
                            <select 
                              value={selectedImageModel}
                              onChange={(e) => setSelectedImageModel(e.target.value)}
                              className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm font-medium"
                            >
                              {IMAGE_MODELS.map(m => (
                                <option key={m.id} value={m.id}>{m.name}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {editTab === 'video_prompt' && (
                        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                                <Video size={16} className="text-slate-400" />
                                مطالبة تحريك الفيديو (Video Prompt)
                              </label>
                              <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded uppercase">حركي</span>
                            </div>
                            <textarea 
                              value={editingItem.post.videoPrompt || ''}
                              onChange={(e) => setEditingItem({
                                ...editingItem,
                                post: { ...editingItem.post, videoPrompt: e.target.value }
                              })}
                              className="w-full px-5 py-4 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none min-h-[200px] font-mono text-sm bg-slate-50/30"
                              dir="ltr"
                              placeholder="صف كيفية تحريك هذه الصورة لاحقاً..."
                            />
                          </div>
                          
                          <div className="space-y-3">
                            <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                              <Video size={16} className="text-slate-400" />
                              نموذج توليد الفيديو
                            </label>
                            <select 
                              value={selectedVideoModel}
                              onChange={(e) => setSelectedVideoModel(e.target.value)}
                              className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm font-medium"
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
                    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                            <Video size={16} className="text-slate-400" />
                            مطالبة تحريك الفيديو (Motion Prompt)
                          </label>
                          <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded uppercase">حركي</span>
                        </div>
                        <textarea 
                          value={editingItem.post.videoPrompt || ''}
                          onChange={(e) => setEditingItem({
                            ...editingItem,
                            post: { ...editingItem.post, videoPrompt: e.target.value }
                          })}
                          className="w-full px-5 py-4 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 outline-none min-h-[200px] font-mono text-sm bg-slate-50/30"
                          dir="ltr"
                        />
                      </div>
                      <div className="space-y-3">
                        <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                          <Video size={16} className="text-slate-400" />
                          نموذج توليد الفيديو
                        </label>
                        <select 
                          value={selectedVideoModel}
                          onChange={(e) => setSelectedVideoModel(e.target.value)}
                          className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm font-medium"
                        >
                          {VIDEO_MODELS.map(m => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Shared Metadata */}
                  <div className="p-6 bg-slate-50 rounded-[1.5rem] border border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2 md:col-span-2">
                      <label className="text-xs font-bold text-slate-500">العنوان / الفكرة</label>
                      <input 
                        type="text" 
                        value={editingItem.post.idea}
                        onChange={(e) => setEditingItem({...editingItem, post: {...editingItem.post, idea: e.target.value}})}
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-slate-800"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-500">سيناريو المشهد</label>
                      <textarea 
                        value={editingItem.post.scenario || ''}
                        onChange={(e) => setEditingItem({...editingItem, post: {...editingItem.post, scenario: e.target.value}})}
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[80px] text-sm leading-relaxed"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-8 border-t border-slate-100 flex justify-end items-center gap-4 bg-white">
                  <div className="mr-auto hidden lg:block">
                    <p className="text-[10px] font-bold text-slate-400 max-w-[200px] leading-tight">سيتم معالجة التغييرات وتوليد نسخة جديدة بناءً على تفضيلات الحفظ الخاصة بك.</p>
                  </div>
                  
                  <div className="flex items-center gap-4 bg-slate-50 px-4 py-2 rounded-xl border border-slate-100">
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <div className={`w-10 h-6 rounded-full transition-all relative ${saveAsCopy ? 'bg-emerald-600' : 'bg-slate-300'}`}>
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${saveAsCopy ? 'right-5' : 'right-1'}`} />
                      </div>
                      <input 
                        type="checkbox" 
                        className="hidden" 
                        checked={saveAsCopy}
                        onChange={(e) => setSaveAsCopy(e.target.checked)}
                      />
                      <span className="text-sm font-bold text-slate-700 group-hover:text-emerald-700 transition-colors">حفظ كنسخة جديدة</span>
                    </label>
                  </div>

                  <button 
                    onClick={() => { setIsEditingModalOpen(false); setEditingItem({} as any); }}
                    disabled={isRegenerating}
                    className="px-8 py-3.5 text-slate-600 font-bold hover:bg-slate-50 rounded-2xl transition-all disabled:opacity-50"
                  >
                    تجاهل
                  </button>
                  <button 
                    onClick={handleUpdatePost}
                    disabled={isRegenerating}
                    className="px-10 py-3.5 bg-emerald-600 text-white font-bold hover:bg-emerald-700 rounded-2xl shadow-xl shadow-emerald-600/20 transition-all flex items-center justify-center gap-3 min-w-[200px] disabled:opacity-50"
                  >
                    {isRegenerating ? (
                      <>
                        <Loader2 size={20} className="animate-spin" />
                        <span>جاري العمل...</span>
                      </>
                    ) : (
                      <>
                        <Wand2 size={20} />
                        <span>
                           {editingItem.mediaType === 'image' && editTab === 'video_prompt' ? 'حفظ وبدء توليد الفيديو' : 
                            editingItem.mediaType === 'image' ? 'توليد الصورة' : 
                            'حفظ وإعادة توليد الفيديو'}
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
