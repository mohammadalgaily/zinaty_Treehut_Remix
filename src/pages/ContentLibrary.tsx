import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, orderBy, where, deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateVideo } from '../lib/gemini';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Filter, Calendar as CalendarIcon, MoreVertical, Trash2, Edit3, ExternalLink, Image as ImageIcon, Video, Play, Pause, RefreshCw, Loader2, Wand2 } from 'lucide-react';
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

  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [reschedulingPost, setReschedulingPost] = useState<Post | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [generatingVideoId, setGeneratingVideoId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
    if (!editingPost) return;
    try {
      await updateDoc(doc(db, 'posts', editingPost.id), {
        idea: editingPost.idea,
        script: editingPost.script,
        scenario: editingPost.scenario
      });
      setPosts(posts.map(p => p.id === editingPost.id ? editingPost : p));
      setEditingPost(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `posts/${editingPost.id}`);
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
      
      const videoUrl = await generateVideo(post.imageUrl, post.videoPrompt, "9:16");
      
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

  return (
    <div className="max-w-7xl mx-auto space-y-8" dir="rtl">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">مكتبة المحتوى</h1>
          <p className="text-slate-500 mt-2">إدارة جميع المنشورات والوسائط التي تم إنشاؤها</p>
        </div>
        <button 
          onClick={fetchPosts}
          className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-xl font-medium hover:bg-slate-50 transition-colors"
        >
          <RefreshCw size={18} />
          <span>تحديث</span>
        </button>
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
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 shrink-0">
            <Filter size={16} className="text-slate-400" />
            <select 
              value={filterPlatform} 
              onChange={(e) => setFilterPlatform(e.target.value)}
              className="bg-transparent border-none text-sm font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">كل المنصات</option>
              <option value="Instagram">إنستجرام</option>
              <option value="TikTok">تيك توك</option>
              <option value="Snapchat">سناب شات</option>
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
            {filteredPosts.map((post) => (
              <motion.div
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                key={post.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all group"
              >
                {/* Media Preview */}
                <div className="relative aspect-[4/5] bg-slate-100 overflow-hidden">
                  {post.type === 'video' && post.videoUrl ? (
                    <VideoPlayer 
                      src={post.videoUrl} 
                      className="w-full h-full object-cover"
                    />
                  ) : post.imageUrl ? (
                    <div className="relative w-full h-full">
                      <img 
                        src={post.imageUrl} 
                        alt={post.idea} 
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      {post.type === 'video' && (
                        <div className="absolute inset-0 bg-slate-900/40 flex flex-col items-center justify-center p-4 text-center">
                          {post.videoStatus === 'generating' ? (
                            generatingVideoId === post.id ? (
                              <>
                                <Loader2 className="animate-spin text-white mb-2" size={32} />
                                <span className="text-white font-medium text-sm">جاري توليد الفيديو...</span>
                              </>
                            ) : (
                              <>
                                <Loader2 className="text-white/50 mb-2" size={32} />
                                <span className="text-white/80 font-medium text-sm mb-3">توليد معلق</span>
                                <button 
                                  onClick={() => handleGenerateVideo(post)}
                                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-medium text-sm flex items-center gap-2 transition-colors shadow-lg"
                                >
                                  <RefreshCw size={16} />
                                  إعادة المحاولة
                                </button>
                              </>
                            )
                          ) : (
                            <>
                              <Video className="text-white/80 mb-3" size={32} />
                              <button 
                                onClick={() => handleGenerateVideo(post)}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-medium text-sm flex items-center gap-2 transition-colors shadow-lg"
                              >
                                <Wand2 size={16} />
                                توليد الفيديو
                              </button>
                              {post.videoStatus === 'failed' && (
                                <span className="text-red-300 text-xs mt-2 font-medium bg-red-900/50 px-2 py-1 rounded">فشل التوليد، حاول مجدداً</span>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      {post.type === 'video' ? <Video size={48} /> : <ImageIcon size={48} />}
                    </div>
                  )}
                  
                  <div className="absolute top-3 right-3 flex gap-2">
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
                  <div className="absolute top-3 left-3">
                    <button 
                      onClick={() => setActiveMenu(activeMenu === post.id ? null : post.id)}
                      className="w-8 h-8 bg-white/90 backdrop-blur-sm rounded-lg flex items-center justify-center text-slate-700 hover:bg-white shadow-sm transition-colors"
                    >
                      <MoreVertical size={16} />
                    </button>
                    
                    <AnimatePresence>
                      {activeMenu === post.id && (
                        <motion.div 
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          className="absolute left-0 top-10 w-40 bg-white rounded-xl shadow-xl border border-slate-100 py-1 z-10"
                        >
                          <button 
                            onClick={() => { setEditingPost(post); setActiveMenu(null); }}
                            className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                          >
                            <Edit3 size={14} /> تعديل
                          </button>
                          <button 
                            onClick={() => { setReschedulingPost(post); setActiveMenu(null); }}
                            className="w-full px-4 py-2 text-right text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                          >
                            <CalendarIcon size={14} /> إعادة جدولة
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
            ))}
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

        {editingPost && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                <h2 className="text-xl font-bold text-slate-800">تعديل المحتوى</h2>
                <button onClick={() => setEditingPost(null)} className="text-slate-400 hover:text-slate-600">
                  <Trash2 size={20} className="opacity-0" /> {/* Placeholder for alignment */}
                </button>
              </div>
              <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">الفكرة</label>
                  <input 
                    type="text" 
                    value={editingPost.idea}
                    onChange={(e) => setEditingPost({...editingPost, idea: e.target.value})}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">السيناريو</label>
                  <textarea 
                    value={editingPost.scenario || ''}
                    onChange={(e) => setEditingPost({...editingPost, scenario: e.target.value})}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">النص (Script)</label>
                  <textarea 
                    value={editingPost.script || ''}
                    onChange={(e) => setEditingPost({...editingPost, script: e.target.value})}
                    className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none min-h-[100px]"
                  />
                </div>
              </div>
              <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50">
                <button 
                  onClick={() => setEditingPost(null)}
                  className="px-6 py-2 text-slate-600 font-medium hover:bg-slate-200 rounded-xl transition-colors"
                >
                  إلغاء
                </button>
                <button 
                  onClick={handleUpdatePost}
                  className="px-6 py-2 bg-emerald-600 text-white font-medium hover:bg-emerald-700 rounded-xl transition-colors"
                >
                  حفظ التعديلات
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
