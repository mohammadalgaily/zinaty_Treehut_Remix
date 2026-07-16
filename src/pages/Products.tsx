import React, { useState, useEffect, useRef } from 'react';
import { collection, query, getDocs, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { Plus, Trash2, Image as ImageIcon, X, Upload, Edit, Star } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface Product {
  id: string;
  name: string;
  description: string;
  imageUrl?: string; // Legacy
  imageUrls?: string[];
  category?: string;
}

const compressImage = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 800;
        const MAX_HEIGHT = 800;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = (error) => reject(error);
    };
    reader.onerror = (error) => reject(error);
  });
};

export default function Products() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: '', description: '', category: '', imageUrls: [] as string[] });
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const seedInitialProducts = async (userId: string) => {
    const defaultProducts = [
      {
        name: 'مقشر السكر بجوز الهند (Coco Colada)',
        description: 'مقشر السكر اللطيف برائحة جوز الهند الاستوائية للحصول على بشرة ناعمة ومشرقة.',
        category: 'scrub',
        imageUrls: ['https://images.unsplash.com/photo-1608248597279-f99d160bfcbc?auto=format&fit=crop&w=600&q=80'],
        createdAt: new Date().toISOString(),
        authorId: userId
      },
      {
        name: 'مقشر السكر بالورد المغربي (Moroccan Rose)',
        description: 'مقشر السكر بزيت الورد المغربي وزيت الأركان لترطيب عميق ورائحة زهرية ساحرة.',
        category: 'scrub',
        imageUrls: ['https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80'],
        createdAt: new Date().toISOString(),
        authorId: userId
      },
      {
        name: 'زبدة الجسم بفيتامين سي (Vitamin C Body Butter)',
        description: 'زبدة جسم غنية بفيتامين سي والنياسيناميد لتفتيح البشرة وترطيبها طوال اليوم.',
        category: 'butter',
        imageUrls: ['https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19?auto=format&fit=crop&w=600&q=80'],
        createdAt: new Date().toISOString(),
        authorId: userId
      }
    ];

    const added = [];
    for (const prod of defaultProducts) {
      const docRef = await addDoc(collection(db, 'products'), prod);
      added.push({ id: docRef.id, ...prod });
    }
    return added;
  };

  const fetchProducts = async (userId: string) => {
    try {
      setErrorMsg(null);
      const q = query(collection(db, 'products'));
      const snapshot = await getDocs(q);
      if (snapshot.empty) {
        const seeded = await seedInitialProducts(userId);
        setProducts(seeded);
      } else {
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product));
        setProducts(data);
      }
    } catch (error: any) {
      if (error?.message?.includes('Quota') || error?.message?.includes('quota')) {
        setErrorMsg("لقد استنفدت الحد اليومي المجاني لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً.");
      } else {
        try {
          handleFirestoreError(error, OperationType.LIST, 'products');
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
        fetchProducts(user.uid);
      } else {
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleOpenAdd = () => {
    setEditingId(null);
    setFormData({ name: '', description: '', category: '', imageUrls: [] });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (product: Product) => {
    setEditingId(product.id);
    const urls = product.imageUrls ? [...product.imageUrls] : (product.imageUrl ? [product.imageUrl] : []);
    setFormData({
      name: product.name || '',
      description: product.description || '',
      category: product.category || '',
      imageUrls: urls
    });
    setIsFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    
    try {
      const productData = {
        name: formData.name,
        description: formData.description,
        category: formData.category,
        imageUrls: formData.imageUrls,
        authorId: auth.currentUser.uid,
      };

      if (editingId) {
        await updateDoc(doc(db, 'products', editingId), productData);
      } else {
        await addDoc(collection(db, 'products'), {
          ...productData,
          createdAt: new Date().toISOString()
        });
      }
      
      setIsFormOpen(false);
      fetchProducts(auth.currentUser.uid);
    } catch (error) {
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'products');
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!window.confirm('هل أنت متأكد من حذف هذا المنتج؟')) return;
    if (!auth.currentUser) return;
    try {
      await deleteDoc(doc(db, 'products', id));
      fetchProducts(auth.currentUser.uid);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${id}`);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    try {
      const newImages: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.type.startsWith('image/')) {
          const base64 = await compressImage(file);
          newImages.push(base64);
        }
      }
      setFormData(prev => ({
        ...prev,
        imageUrls: [...prev.imageUrls, ...newImages].slice(0, 10) // Max 10 images
      }));
    } catch (error) {
      console.error('Error uploading images:', error);
      alert('حدث خطأ أثناء معالجة الصور.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const setPrimaryImage = (index: number) => {
    if (index === 0) return; // Already primary
    setFormData(prev => {
      const newUrls = [...prev.imageUrls];
      const selectedUrl = newUrls[index];
      // Move selected to front
      newUrls.splice(index, 1);
      newUrls.unshift(selectedUrl);
      return { ...prev, imageUrls: newUrls };
    });
  };

  const removeImage = (index: number) => {
    setFormData(prev => ({
      ...prev,
      imageUrls: prev.imageUrls.filter((_, i) => i !== index)
    }));
  };

  return (
    <div className="space-y-8" dir="rtl">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">المنتجات</h1>
          <p className="text-slate-500 mt-2">إدارة منتجات Treehutshea المتاحة لتوليد المحتوى</p>
        </div>
        <button
          onClick={handleOpenAdd}
          className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-medium transition-colors shadow-sm"
        >
          <Plus size={20} />
          <span>إضافة منتج</span>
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

      <AnimatePresence>
        {isFormOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 overflow-hidden"
          >
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-slate-800">{editingId ? 'تعديل المنتج' : 'إضافة منتج جديد'}</h2>
              <button onClick={() => setIsFormOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X size={24} />
              </button>
            </div>
            
            <form onSubmit={handleSaveProduct} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">اسم المنتج</label>
                    <input
                      required
                      type="text"
                      value={formData.name}
                      onChange={e => setFormData({...formData, name: e.target.value})}
                      className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                      placeholder="مثال: زبدة الشيا للترطيب"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">التصنيف</label>
                    <input
                      type="text"
                      value={formData.category}
                      onChange={e => setFormData({...formData, category: e.target.value})}
                      className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                      placeholder="مثال: العناية بالجسم"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">وصف المنتج (يستخدم للذكاء الاصطناعي)</label>
                    <textarea
                      required
                      rows={5}
                      value={formData.description}
                      onChange={e => setFormData({...formData, description: e.target.value})}
                      className="w-full px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none resize-none"
                      placeholder="اكتب وصفاً مفصلاً لفوائد المنتج ومكوناته..."
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <label className="block text-sm font-medium text-slate-700 mb-1">صور المنتج (الحد الأقصى 10) - الصورة الأولى تستخدم كصورة مرجعية</label>
                  
                  <div className="grid grid-cols-3 gap-3">
                    {formData.imageUrls.map((url, idx) => (
                      <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 group">
                        <img src={url} alt={`Product ${idx}`} className="w-full h-full object-cover" />
                        
                        {idx === 0 && (
                          <div className="absolute top-1 left-1 bg-yellow-400 text-white text-[10px] px-1.5 py-0.5 rounded shadow-sm font-bold z-10">
                            أساسية
                          </div>
                        )}
                        
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                          {idx !== 0 && (
                            <button
                              type="button"
                              onClick={() => setPrimaryImage(idx)}
                              className="p-1.5 bg-yellow-400 text-white rounded-md hover:bg-yellow-500 transition-colors"
                              title="تعيين كصورة أساسية (Start Frame)"
                            >
                              <Star size={16} fill="currentColor" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeImage(idx)}
                            className="p-1.5 bg-red-500 text-white rounded-md hover:bg-red-600 transition-colors"
                            title="حذف الصورة"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                    
                    {formData.imageUrls.length < 10 && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                        className="aspect-square rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 hover:bg-slate-50 hover:border-emerald-500 hover:text-emerald-600 transition-colors disabled:opacity-50"
                      >
                        {isUploading ? (
                          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-emerald-600"></div>
                        ) : (
                          <>
                            <Upload size={24} className="mb-2" />
                            <span className="text-xs font-medium">رفع صورة</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImageUpload}
                    accept="image/*"
                    multiple
                    className="hidden"
                  />
                  <p className="text-xs text-slate-500 mt-2">
                    سيتم ضغط الصور تلقائياً لتسريع التحميل.
                  </p>
                </div>
              </div>
              
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-5 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-medium transition-colors"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="px-5 py-2 bg-emerald-600 text-white rounded-xl font-medium hover:bg-emerald-700 transition-colors shadow-sm disabled:opacity-50"
                >
                  {editingId ? 'حفظ التعديلات' : 'إضافة المنتج'}
                </button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map((product) => {
            const displayImage = product.imageUrls?.[0] || product.imageUrl;
            
            return (
              <div 
                key={product.id} 
                onClick={() => handleOpenEdit(product)}
                className="bg-white rounded-2xl overflow-hidden shadow-sm border border-slate-200 hover:shadow-md transition-all group cursor-pointer hover:border-emerald-300"
              >
                <div className="h-48 bg-slate-100 relative">
                  {displayImage ? (
                    <img src={displayImage} alt={product.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <ImageIcon size={48} opacity={0.5} />
                    </div>
                  )}
                  
                  {/* Image count badge */}
                  {product.imageUrls && product.imageUrls.length > 1 && (
                    <div className="absolute bottom-3 right-3 bg-black/60 text-white text-xs font-bold px-2 py-1 rounded-md backdrop-blur-sm">
                      +{product.imageUrls.length - 1} صور
                    </div>
                  )}

                  <div className="absolute top-3 left-3 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenEdit(product);
                      }}
                      className="p-2 bg-white/90 text-blue-600 rounded-lg hover:bg-blue-50 shadow-sm"
                    >
                      <Edit size={18} />
                    </button>
                    <button
                      onClick={(e) => handleDelete(e, product.id)}
                      className="p-2 bg-white/90 text-red-500 rounded-lg hover:bg-red-50 shadow-sm"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
                <div className="p-5">
                  <div className="flex justify-between items-start mb-2 gap-2">
                    <h3 className="font-bold text-lg text-slate-900 group-hover:text-emerald-700 transition-colors flex-1 min-w-0 break-words">{product.name}</h3>
                    {product.category && (
                      <span className="px-2.5 py-1 bg-slate-100 text-slate-600 text-xs font-medium rounded-md shrink-0">
                        {product.category}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 text-sm line-clamp-3 leading-relaxed">{product.description}</p>
                </div>
              </div>
            );
          })}
          {products.length === 0 && !isFormOpen && (
            <div className="col-span-full py-12 text-center text-slate-500 bg-white rounded-2xl border border-dashed border-slate-300">
              لا توجد منتجات مسجلة. قم بإضافة منتجات للبدء في توليد المحتوى.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
