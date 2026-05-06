import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, orderBy, where, deleteDoc, doc, updateDoc, addDoc, getDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateVideo, generateImage } from '../lib/gemini';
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
  videoModel?: 'veo3.1' | 'seedance2.0';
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
  const [activeMenu, setActiveMenu] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<LibraryItem | null>(null);
  const [reschedulingPost, setReschedulingPost] = useState<Post | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [generatingVideoId, setGeneratingVideoId] = useState<string | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedPosts, setSelectedPosts] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);

  const fetchPosts = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    try {
      setErrorMsg(null);
      const q = query(
        collection(db, 'posts'),
        where('authorId', '==', auth.currentUser.uid),
        orderBy('createdAt', 'desc')
      );
      const snapshot = await getDocs(q);
      const fetchedPosts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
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
      setPosts(posts.filter(p => p.id !== deletingPostId));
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
    const matchesType = filterType === 'all' || post.type === filterType;
    
    return matchesSearch && matchesPlatform && matchesStatus && matchesType;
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
    if (!editingItem) return;
    
    setIsRegenerating(true);
    try {
      const newPostData = { ...editingItem.post };
      delete (newPostData as any).id;
      newPostData.createdAt = new Date().toISOString();
      
      // We assume editingItem is bound to input changes in the modal by modifying editingItem.post directly in state.
      
      if (editingItem.mediaType === 'image') {
        let referenceImageBase64 = undefined;
        if (editingItem.post.productId) {
          const productDoc = await getDoc(doc(db, 'products', editingItem.post.productId));
          if (productDoc.exists()) {
            const productData = productDoc.data();
            referenceImageBase64 = productData.imageUrls?.[0] || productData.imageUrl;
          }
        }

        const newImageUrl = await generateImage(editingItem.post.imagePrompt || '', editingItem.post.platform as any, referenceImageBase64);
        newPostData.imageUrl = newImageUrl;
        newPostData.videoStatus = 'pending';
        delete newPostData.videoUrl;
        
        const docRef = await addDoc(collection(db, 'posts'), newPostData);
        const newPost = { id: docRef.id, ...newPostData };
        setPosts([newPost, ...posts]);
      } else {
        newPostData.videoStatus = 'generating';
        delete newPostData.videoUrl;
        
        const docRef = await addDoc(collection(db, 'posts'), newPostData);
        const newPost = { id: docRef.id, ...newPostData };
        setPosts([newPost, ...posts]);
        
        handleGenerateVideo(newPost);
      }

      setEditingItem(null);
    } catch (error: any) {
      console.error(error);
      alert(error.message || "حدث خطأ أثناء إعادة التوليد.");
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
      setPosts(posts.map(p => p.id === reschedulingPost.id ? { ...p, scheduledDate: new Date(newDate).toISOString(), status: 'scheduled' } : p));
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
      setPosts(posts.map(p => p.id === post.id ? { ...p, videoStatus: 'generating' } : p));
      
      const videoUrl = await generateVideo(post.imageUrl, post.videoPrompt, "9:16", 3, (post.videoModel as 'veo3.1' | 'seedance2.0') || 'veo3.1');
      
      await updateDoc(doc(db, 'posts', post.id), { 
        videoUrl, 
        videoStatus: 'completed' 
      });
      setPosts(posts.map(p => p.id === post.id ? { ...p, videoUrl, videoStatus: 'completed' } : p));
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
      setPosts(posts.map(p => p.id === post.id ? { ...p, videoStatus: 'failed' } : p));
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
      const response = await fetch(url);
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

  const libraryItems: LibraryItem[] = filteredPosts.flatMap(post => {
    const items: LibraryItem[] = [];
    
    // Always add the image item
    items.push({ id: `${post.id}-image`, post, mediaType: 'image' });
    
    // If it's a video post and has a status other than pending, add the video item
    if (post.type === 'video' && post.videoStatus && post.videoStatus !== 'pending') {
      items.push({ id: `${post.id}-video`, post, mediaType: 'video' });
    }
    
    return items;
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
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input 
            type="text" 
            placeholder="ابحث في الأفكار أو النصوص..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
          />
        </div>
        
        <div className="flex items-center gap-3 w-full md:w-auto overflow-x-auto pb-2 md:pb-0">
          <button
            onClick={toggleAllSelection}
            className="flex items-center gap-2 bg-slate-50 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl text-sm font-medium hover:bg-slate-100 transition-colors shrink-0"
          >
            <CheckSquare size={16} className={selectedPosts.length === filteredPosts.length && filteredPosts.length > 0 ? "text-emerald-600" : "text-slate-400"} />
            <span>تحديد الكل</span>
          </button>
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 shrink-0">
            <Filter size={16} className="text-slate-400" />
            <select 
              value={filterPlatform} 
              onChange={(e) => setFilterPlatform(e.target.value)}
              className="bg-transparent border-none text-sm font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الأبعاد</option>
              <option value="9:16">9:16 (عامودي)</option>
              <option value="1:1">1:1 (مربع)</option>
              <option value="16:9">16:9 (أفقي)</option>
            </select>
          </div>
          
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 shrink-0">
            <select 
              value={filterStatus} 
              onChange={(e) => setFilterStatus(e.target.value)}
              className="bg-transparent border-none text-sm font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الحالات</option>
              <option value="draft">مسودة</option>
              <option value="scheduled">مجدول</option>
              <option value="published">منشور</option>
            </select>
          </div>

          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 shrink-0">
            <select 
              value={filterType} 
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-transparent border-none text-sm font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل الأنواع</option>
              <option value="image">صورة</option>
              <option value="video">فيديو</option>
            </select>
          </div>
        </div>
      </div>

      {/* Content Grid */}
      {loading ? (
        <div className="flex justify-center items-center py-20">
          <Loader2 className="animate-spin text-emerald-600" size={40} />
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-400">
            <ImageIcon size={32} />
          </div>
          <h3 className="text-xl font-bold text-slate-800 mb-2">لا يوجد محتوى</h3>
          <p className="text-slate-500">لم يتم العثور على أي منشورات تطابق معايير البحث.</p>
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
                            onClick={() => { setEditingItem(item); setActiveMenu(null); }}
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

        {editingItem && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                <h2 className="text-xl font-bold text-slate-800">إعادة توليد المحتوى ({editingItem.mediaType === 'video' ? 'فيديو' : 'صورة'})</h2>
                <button onClick={() => setEditingItem(null)} className="text-slate-400 hover:text-slate-600">
                  <Trash2 size={20} className="opacity-0" /> {/* Placeholder for alignment */}
                </button>
              </div>
              <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">وصف المولد (Prompt)</label>
                  <textarea 
                    value={editingItem.mediaType === 'image' ? (editingItem.post.imagePrompt || '') : (editingItem.post.videoPrompt || '')}
                    onChange={(e) => {
                      const newPrompt = e.target.value;
                      setEditingItem({
                        ...editingItem,
                        post: {
                          ...editingItem.post,
                          ...(editingItem.mediaType === 'image' ? { imagePrompt: newPrompt } : { videoPrompt: newPrompt })
                        }
                      });
                    }}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[150px] font-mono text-sm"
                    dir="ltr"
                    placeholder="Enter the prompt here..."
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">الفكرة</label>
                  <input 
                    type="text" 
                    value={editingItem.post.idea}
                    onChange={(e) => setEditingItem({...editingItem, post: {...editingItem.post, idea: e.target.value}})}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">السيناريو</label>
                  <textarea 
                    value={editingItem.post.scenario || ''}
                    onChange={(e) => setEditingItem({...editingItem, post: {...editingItem.post, scenario: e.target.value}})}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">النص (Script)</label>
                  <textarea 
                    value={editingItem.post.script || ''}
                    onChange={(e) => setEditingItem({...editingItem, post: {...editingItem.post, script: e.target.value}})}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px]"
                  />
                </div>
              </div>
              <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50">
                <button 
                  onClick={() => setEditingItem(null)}
                  disabled={isRegenerating}
                  className="px-6 py-2 text-slate-600 font-medium hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button 
                  onClick={handleUpdatePost}
                  disabled={isRegenerating}
                  className="px-6 py-2 bg-emerald-600 text-white font-medium hover:bg-emerald-700 rounded-xl transition-colors flex items-center justify-center gap-2 min-w-[140px] disabled:opacity-50"
                >
                  {isRegenerating ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      جاري التوليد...
                    </>
                  ) : (
                    "توليد نسخة جديدة"
                  )}
                </button>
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
