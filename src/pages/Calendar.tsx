import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, orderBy, updateDoc, doc, where } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { format, isSameDay, parseISO } from 'date-fns';
import { arSA } from 'date-fns/locale';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/dist/style.css';
import { motion, AnimatePresence } from 'framer-motion';
import { Video, Image as ImageIcon, FileText, CheckCircle2, Clock, XCircle, CalendarDays, Smartphone, Wand2, Loader2 } from 'lucide-react';
import VideoPlayer from '../components/VideoPlayer';
import { generateVideo } from '../lib/gemini';
import { inferVideoModelFromPost } from '../lib/constants';

interface Post {
  id: string;
  campaignId: string;
  productId: string;
  platform?: string;
  idea: string;
  scenario: string;
  script: string;
  imagePrompt: string;
  imageUrl?: string;
  imageGeneratedAt?: string;
  videoUrl?: string;
  videoGeneratedAt?: string;
  videoModel?: string;
  templateCode?: string;
  templateName?: string;
  videoStatus?: 'pending' | 'generating' | 'completed' | 'failed';
  videoPrompt?: string;
  scheduledDate?: string;
  status: 'draft' | 'approved' | 'published' | 'scheduled' | 'failed';
  createdAt: string;
}

export default function Calendar() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date());
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [generatingVideoId, setGeneratingVideoId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const fetchPosts = async () => {
      if (!auth.currentUser) return;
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
            handleFirestoreError(error, OperationType.LIST, 'posts');
          } catch (e) {
            console.error(e);
          }
        }
      } finally {
        setLoading(false);
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchPosts();
      } else {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const handleStatusChange = async (postId: string, newStatus: Post['status']) => {
    try {
      await updateDoc(doc(db, 'posts', postId), { status: newStatus });
      setPosts(posts.map(p => p.id === postId ? { ...p, status: newStatus } : p));
      if (selectedPost?.id === postId) {
        setSelectedPost({ ...selectedPost, status: newStatus });
      }
    } catch (error: any) {
      if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
        setErrorMsg("لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.");
      } else {
        try {
          handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
        } catch (e) {
          console.error(e);
        }
      }
    }
  };

  const handleGenerateVideo = async (post: Post) => {
    if (!post.imageUrl || !post.videoPrompt) {
      setErrorMsg('الصورة الافتتاحية أو وصف الفيديو غير متوفر.');
      return;
    }
    
    setGeneratingVideoId(post.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'posts', post.id), { videoStatus: 'generating' });
      setPosts(posts.map(p => p.id === post.id ? { ...p, videoStatus: 'generating' } : p));
      if (selectedPost?.id === post.id) setSelectedPost({ ...selectedPost, videoStatus: 'generating' });
      
      const modelToUse = inferVideoModelFromPost(post);
      const videoUrl = await generateVideo(post.imageUrl, post.videoPrompt, "9:16", 3, modelToUse, post.id);
      const videoGeneratedAt = new Date().toISOString();
      
      await updateDoc(doc(db, 'posts', post.id), { 
        videoUrl, 
        videoStatus: 'completed',
        videoGeneratedAt,
        videoModel: modelToUse
      });
      setPosts(posts.map(p => p.id === post.id ? { ...p, videoUrl, videoStatus: 'completed', videoGeneratedAt, videoModel: modelToUse } : p));
      if (selectedPost?.id === post.id) setSelectedPost({ ...selectedPost, videoUrl, videoStatus: 'completed', videoGeneratedAt, videoModel: modelToUse });
    } catch (error: any) {
      setErrorMsg(error?.message || "حدث خطأ أثناء توليد الفيديو.");
      
      const isDbQuota = error.message?.includes('quota') || error.message?.includes('resource-exhausted');
      if (!isDbQuota) {
        try {
          await updateDoc(doc(db, 'posts', post.id), { videoStatus: 'failed' });
        } catch (_e) {}
      }
      setPosts(posts.map(p => p.id === post.id ? { ...p, videoStatus: 'failed' } : p));
      if (selectedPost?.id === post.id) setSelectedPost({ ...selectedPost, videoStatus: 'failed' });
    } finally {
      setGeneratingVideoId(null);
    }
  };

  const selectedDatePosts = posts.filter(post => {
    if (!selectedDate) return false;
    // If no scheduled date, fallback to created date for display purposes
    const postDate = post.scheduledDate ? parseISO(post.scheduledDate) : parseISO(post.createdAt);
    return isSameDay(postDate, selectedDate);
  });

  // Custom styles for react-day-picker
  const css = `
    .rdp {
      --rdp-cell-size: 45px;
      --rdp-accent-color: #059669;
      --rdp-background-color: #ecfdf5;
      margin: 0;
    }
    .rdp-day_selected, .rdp-day_selected:focus-visible, .rdp-day_selected:hover {
      color: white;
      opacity: 1;
      background-color: var(--rdp-accent-color);
    }
  `;

  return (
    <div className="space-y-8" dir="rtl">
      <style>{css}</style>
      
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">تقويم النشر</h1>
        <p className="text-slate-500 mt-2">إدارة ومراجعة المحتوى المجدول للنشر</p>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center gap-3">
          <svg className="w-6 h-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span className="font-medium">{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Calendar Sidebar */}
        <div className="lg:col-span-1 bg-white rounded-2xl p-6 shadow-sm border border-slate-200 h-fit">
          <DayPicker
            mode="single"
            selected={selectedDate}
            onSelect={setSelectedDate}
            locale={arSA}
            dir="rtl"
            modifiers={{
              hasPost: posts.map(p => p.scheduledDate ? parseISO(p.scheduledDate) : parseISO(p.createdAt))
            }}
            modifiersStyles={{
              hasPost: { fontWeight: 'bold', textDecoration: 'underline', textDecorationColor: '#059669' }
            }}
          />
        </div>

        {/* Posts List */}
        <div className="lg:col-span-2 space-y-6">
          <div className="flex items-center justify-between bg-white p-4 rounded-xl shadow-sm border border-slate-200">
            <h2 className="text-lg font-bold text-slate-800">
              منشورات يوم {selectedDate ? format(selectedDate, 'EEEE، d MMMM yyyy', { locale: arSA }) : 'غير محدد'}
            </h2>
            <span className="bg-emerald-100 text-emerald-700 px-3 py-1 rounded-full text-sm font-bold">
              {selectedDatePosts.length} منشور
            </span>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
            </div>
          ) : selectedDatePosts.length > 0 ? (
            <div className="space-y-4">
              {selectedDatePosts.map(post => (
                <motion.div
                  key={post.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200 hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => setSelectedPost(post)}
                >
                  <div className="flex gap-4">
                    <div className="w-24 h-24 bg-slate-100 rounded-xl overflow-hidden shrink-0 relative">
                      {post.imageUrl ? (
                        <img src={post.imageUrl} alt="Post preview" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <ImageIcon size={24} />
                        </div>
                      )}
                      {post.videoUrl && (
                        <div className="absolute bottom-1 right-1 bg-black/60 text-white p-1 rounded-md">
                          <Video size={14} />
                        </div>
                      )}
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start mb-2 gap-4">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <h3 className="font-bold text-slate-800 truncate" title={post.idea}>{post.idea}</h3>
                          {post.platform && (
                            <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-xs font-medium flex items-center gap-1 shrink-0 truncate">
                              <Smartphone size={12} className="shrink-0" /> <span className="truncate">{post.platform}</span>
                            </span>
                          )}
                        </div>
                        <span className={`px-2.5 py-1 text-xs font-medium rounded-md shrink-0 flex items-center gap-1 ${
                          post.status === 'published' ? 'bg-blue-100 text-blue-700' :
                          post.status === 'approved' ? 'bg-emerald-100 text-emerald-700' :
                          post.status === 'scheduled' ? 'bg-purple-100 text-purple-700' :
                          'bg-amber-100 text-amber-700'
                        }`}>
                          {post.status === 'published' ? <CheckCircle2 size={12} /> :
                           post.status === 'approved' ? <CheckCircle2 size={12} /> :
                           <Clock size={12} />}
                          {post.status === 'published' ? 'منشور' :
                           post.status === 'approved' ? 'معتمد' : 
                           post.status === 'scheduled' ? 'مجدول' : 'مسودة'}
                        </span>
                      </div>
                      <p className="text-sm text-slate-600 line-clamp-2 mb-3 leading-relaxed break-words">{post.script}</p>
                      <div className="flex gap-2">
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleStatusChange(post.id, 'approved'); }}
                          className="text-xs font-medium text-emerald-600 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          اعتماد
                        </button>
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleStatusChange(post.id, 'published'); }}
                          className="text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          تم النشر
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-2xl p-12 text-center border border-dashed border-slate-300">
              <CalendarDays size={48} className="mx-auto text-slate-300 mb-4" />
              <h3 className="text-lg font-bold text-slate-700 mb-2">لا توجد منشورات</h3>
              <p className="text-slate-500">لم يتم جدولة أي منشورات في هذا اليوم.</p>
            </div>
          )}
        </div>
      </div>

      {/* Post Detail Modal */}
      <AnimatePresence>
        {selectedPost && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" onClick={() => setSelectedPost(null)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
            >
              <div className="flex justify-between items-center p-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <h2 className="font-bold text-lg text-slate-800">تفاصيل المنشور</h2>
                  {selectedPost.platform && (
                    <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-md text-xs font-medium flex items-center gap-1">
                      <Smartphone size={14} /> {selectedPost.platform}
                    </span>
                  )}
                </div>
                <button onClick={() => setSelectedPost(null)} className="text-slate-400 hover:text-slate-600">
                  <XCircle size={24} />
                </button>
              </div>
              
              <div className="p-6 overflow-y-auto flex-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Media */}
                  <div className="space-y-4">
                    <div className="aspect-[9/16] bg-slate-100 rounded-xl overflow-hidden relative">
                      {selectedPost.videoUrl ? (
                        <VideoPlayer src={selectedPost.videoUrl} className="w-full h-full object-cover" controls />
                      ) : selectedPost.imageUrl ? (
                        <div className="relative w-full h-full">
                          <img src={selectedPost.imageUrl} alt="Generated" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                          {selectedPost.videoStatus !== undefined && (
                            <div className="absolute inset-0 bg-slate-900/40 flex flex-col items-center justify-center p-4 text-center">
                              {selectedPost.videoStatus === 'generating' || generatingVideoId === selectedPost.id ? (
                                <>
                                  <Loader2 className="animate-spin text-white mb-2" size={32} />
                                  <span className="text-white font-medium text-sm">جاري توليد الفيديو...</span>
                                </>
                              ) : (
                                <>
                                  <Video className="text-white/80 mb-3" size={32} />
                                  <button 
                                    onClick={() => handleGenerateVideo(selectedPost)}
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-medium text-sm flex items-center gap-2 transition-colors shadow-lg"
                                  >
                                    <Wand2 size={16} />
                                    توليد الفيديو
                                  </button>
                                  {selectedPost.videoStatus === 'failed' && (
                                    <span className="text-red-300 text-xs mt-2 font-medium bg-red-900/50 px-2 py-1 rounded">فشل التوليد، حاول مجدداً</span>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <ImageIcon size={48} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Content */}
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-2">
                        <FileText size={16} /> الفكرة
                      </h3>
                      <p className="text-slate-800 font-medium">{selectedPost.idea}</p>
                    </div>
                    
                    <div>
                      <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-2">
                        <Video size={16} /> السيناريو (المشهد)
                      </h3>
                      <p className="text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                        {selectedPost.scenario}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-2">
                        <FileText size={16} /> النص (Script)
                      </h3>
                      <p className="text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100 whitespace-pre-wrap">
                        {selectedPost.script}
                      </p>
                    </div>
                    
                    <div className="pt-4 border-t border-slate-100">
                      <div className="flex gap-3">
                        <button 
                          onClick={() => handleStatusChange(selectedPost.id, 'approved')}
                          className={`flex-1 py-2.5 rounded-xl font-bold transition-colors ${
                            selectedPost.status === 'approved' ? 'bg-emerald-600 text-white shadow-md' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                          }`}
                        >
                          اعتماد
                        </button>
                        <button 
                          onClick={() => handleStatusChange(selectedPost.id, 'published')}
                          className={`flex-1 py-2.5 rounded-xl font-bold transition-colors ${
                            selectedPost.status === 'published' ? 'bg-blue-600 text-white shadow-md' : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                          }`}
                        >
                          تم النشر
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
