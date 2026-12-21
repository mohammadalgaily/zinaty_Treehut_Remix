import { GoogleGenAI, Type } from "@google/genai";
import { auth, db } from "./firebase";
import { doc, getDoc, collection, getDocs, query } from "firebase/firestore";
import { DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, normalizeVideoModel } from "./constants";

export async function getUserApiKey(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (userDoc.exists() && userDoc.data().geminiApiKey) {
      return userDoc.data().geminiApiKey;
    }
  } catch (error) {
    console.error("Error fetching user API key:", error);
  }
  return null;
}

export async function getUserFalApiKey(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (userDoc.exists() && userDoc.data().falApiKey) {
      return userDoc.data().falApiKey;
    }
  } catch (error) {
    console.error("Error fetching user Fal API key:", error);
  }
  return null;
}

async function getGlobalAiSettings() {
  try {
    const settingsDoc = await getDoc(doc(db, 'settings', 'ai_models'));
    if (settingsDoc.exists()) {
      const data = settingsDoc.data();
      return {
        ...data,
        defaultImageModel: data.defaultImageModel || DEFAULT_IMAGE_MODEL,
        defaultVideoModel: normalizeVideoModel(data.defaultVideoModel)
      };
    }
  } catch (err) {
    console.error("Error fetching global AI settings:", err);
  }
  return { 
    defaultImageModel: DEFAULT_IMAGE_MODEL, 
    defaultVideoModel: DEFAULT_VIDEO_MODEL 
  };
}

async function safeParseJson(response: Response): Promise<any> {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (_err) {
    const isHtml = text.trim().toLowerCase().startsWith('<!doctype') || text.trim().startsWith('<');
    if (isHtml) {
      return {
        error: `CapacityError: Server/Proxy HTTP ${response.status} (${response.statusText || 'Gateway Timeout'})`
      };
    }
    return { error: text.slice(0, 300) };
  }
}

export async function generatePostContent(productName: string, productDescription: string, platforms: string[], brandGuidelines: string, productCategory?: string, recentDimensions?: string, maxRetries = 3, additionalInstructions?: string) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();
  
  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }

      const response = await fetch('/api/generate-post-content', {
        method: 'POST',
        headers,
        body: JSON.stringify({ productName, productDescription, platforms, brandGuidelines, productCategory, recentDimensions, additionalInstructions })
      });
      
      const data = await safeParseJson(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate post content');
      }
      
      return data;
    } catch (error: any) {
      console.warn(`Error generating post content (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isDepletedCredits = error.message?.includes('402') || error.message?.includes('credits are depleted');
      if (isDepletedCredits) {
        throw new Error("نفدت أرصدة الدفع المسبق (402) لمفتاح Gemini API. يرجى تحديث المفتاح في صفحة الإعدادات أو شحن الرصيد في Google AI Studio.");
      }
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك. يرجى التحقق من الفوترة في Google AI Studio أو استخدام مفتاح آخر.");
      }
      
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
                              error.message?.includes('502') ||
                              error.message?.includes('504') ||
                              error.message?.includes('CapacityError') ||
                              error.message?.includes('high demand');
                              
      if (isCapacityError && attempt < maxRetries - 1) {
        attempt++;
        const backoffTime = Math.pow(2, attempt) * 1000 + Math.random() * 1000;
        console.log(`High demand for text generation. Retrying in ${Math.round(backoffTime/1000)}s...`);
        await new Promise(resolve => setTimeout(resolve, backoffTime));
        continue;
      }
      
      if (isCapacityError) {
        throw new Error("عذراً، هناك ضغط كبير على خوادم الذكاء الاصطناعي حالياً. يرجى المحاولة مرة أخرى لاحقاً.");
      }
      throw error;
    }
  }
  throw new Error("فشل توليد المحتوى بعد عدة محاولات.");
}

export async function generateSeedancePrompts(
  productName: string, 
  productDescription: string, 
  maxRetries = 3, 
  additionalInstructions?: string,
  productCategory?: string,
  excludeTemplates?: string[],
  videoModel?: string,
  preferredTemplateId?: string,
  allowedTemplateIds?: string[]
) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();
  
  // Fetch custom templates from Firestore
  let customTemplates: any[] = [];
  try {
    const q = query(collection(db, 'seedanceTemplates'));
    const snapshot = await getDocs(q);
    customTemplates = snapshot.docs.map(docSnap => ({ ...docSnap.data(), id: docSnap.id }))
      .filter((t: any) => t.status !== 'draft' && t.active !== false);
  } catch (err) {
    console.warn("Error fetching templates, will fallback to server defaults:", err);
  }
  
  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }
      
      const response = await fetch('/api/generate-seedance-prompts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ 
          productName, 
          productDescription, 
          customTemplates, 
          additionalInstructions,
          productCategory,
          excludeTemplates,
          videoModel: videoModel ? normalizeVideoModel(videoModel) : undefined,
          preferredTemplateId,
          allowedTemplateIds
        })
      });
      
      const data = await safeParseJson(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate Seedance prompts');
      }
      
      return data;
    } catch (error: any) {
      console.warn(`Error generating Seedance prompts (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isDepletedCredits = error.message?.includes('402') || error.message?.includes('credits are depleted');
      if (isDepletedCredits) {
        throw new Error("نفدت أرصدة الدفع المسبق (402) لمفتاح Gemini API. يرجى تحديث المفتاح في صفحة الإعدادات أو شحن الرصيد في Google AI Studio.");
      }
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك. يرجى التحقق من الفوترة في Google AI Studio أو استخدام مفتاح آخر.");
      }
      
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
                              error.message?.includes('502') ||
                              error.message?.includes('504') ||
                              error.message?.includes('CapacityError') ||
                              error.message?.includes('high demand');
                              
      if (isCapacityError && attempt < maxRetries - 1) {
        attempt++;
        const backoffTime = Math.pow(2, attempt) * 1000 + Math.random() * 1000;
        await new Promise(resolve => setTimeout(resolve, backoffTime));
        continue;
      }
      
      throw error;
    }
  }
  throw new Error("فشل توليد المحتوى بعد عدة محاولات.");
}

async function compressImageBase64(base64Str: string, maxDimension: number = 800, quality: number = 0.8): Promise<string> {
   return new Promise((resolve) => {
      if (typeof window === 'undefined' || !base64Str.startsWith('data:image/')) return resolve(base64Str);
      const img = new Image();
      img.onload = () => {
         let w = img.width;
         let h = img.height;
         const ratio = Math.min(maxDimension / w, maxDimension / h);
         if (ratio < 1) {
            w = w * ratio;
            h = h * ratio;
         }
         const canvas = document.createElement('canvas');
         canvas.width = w;
         canvas.height = h;
         const ctx = canvas.getContext('2d');
         ctx?.drawImage(img, 0, 0, w, h);
         resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(base64Str);
      img.src = base64Str;
   });
}

export async function generateImage(prompt: string, aspectRatio: "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "9:16" | "16:9" | "21:9" = "9:16", referenceImageBase64?: string, maxRetries = 3, imageModel?: string) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();
  const globalSettings = await getGlobalAiSettings();
  const modelToUse = imageModel || globalSettings.defaultImageModel;

  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }

      const response = await fetch('/api/generate-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt, aspectRatio, referenceImageBase64, model: modelToUse })
      });
      
      const data = await safeParseJson(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate image');
      }
      
      if (data.url && data.url.startsWith('data:image/')) {
        return await compressImageBase64(data.url);
      }
      return data.url;
    } catch (error: any) {
      console.warn(`Error generating image (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isDepletedCredits = error.message?.includes('402') || error.message?.includes('credits are depleted');
      if (isDepletedCredits) {
        throw new Error("نفدت أرصدة الدفع المسبق (402) لمفتاح Gemini API لتوليد الصور. يرجى تحديث المفتاح في الإعدادات أو شحن الرصيد.");
      }
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك لتوليد الصور. يرجى التحقق من الفوترة أو استخدام مفتاح آخر.");
      }
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
                              error.message?.includes('502') ||
                              error.message?.includes('504') ||
                              error.message?.includes('CapacityError') ||
                              error.message?.includes('high demand') ||
                              error.message?.includes('code":14');
                              
      if (isCapacityError && attempt < maxRetries - 1) {
        attempt++;
        const backoffTime = Math.pow(2, attempt) * 2000 + Math.random() * 1000;
        console.log(`High demand for image generation. Retrying in ${Math.round(backoffTime/1000)}s...`);
        await new Promise(resolve => setTimeout(resolve, backoffTime));
        continue;
      }
      
      if (isCapacityError) {
        throw new Error("عذراً، هناك ضغط كبير على خوادم توليد الصور حالياً. يرجى المحاولة مرة أخرى لاحقاً.");
      }
      throw error;
    }
  }
  throw new Error("فشل توليد الصورة بعد عدة محاولات.");
}

export async function generateVideo(imageBytesBase64: string, prompt?: string, aspectRatio: "16:9" | "9:16" = "9:16", maxRetries = 3, videoModel?: string, postId?: string, durationSeconds?: number) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();
  const userFalApiKey = await getUserFalApiKey();
  const globalSettings = await getGlobalAiSettings();
  const modelToUse = normalizeVideoModel(videoModel || globalSettings.defaultVideoModel);
  
  const compactImage = imageBytesBase64?.startsWith('data:image/')
    ? await compressImageBase64(imageBytesBase64, 800, 0.85)
    : imageBytesBase64;

  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }
      if (userFalApiKey) {
        headers['x-user-fal-key'] = userFalApiKey;
      }

      const isSeedance = modelToUse === 'seedance-2.5' || modelToUse === 'seedance-2.0';
      const endpoint = isSeedance ? '/api/generate-video-fal' : '/api/generate-video';
      console.log(`[generateVideo] Routing video generation -> model=${modelToUse}, endpoint=${endpoint}, postId=${postId || 'none'}`);

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ imageBytesBase64: compactImage, prompt, aspectRatio, model: modelToUse, postId, durationSeconds })
      });
      
      const data = await safeParseJson(response);
      if (!response.ok) {
        const errorStr = data.error || 'Failed to generate video';
        if (
          errorStr.includes('"code":14') ||
          errorStr.includes('high demand') ||
          errorStr.includes('429') ||
          errorStr.includes('CapacityError')
        ) {
          throw new Error(`CapacityError: ${errorStr}`);
        }
        throw new Error(`Video generation failed: ${errorStr}`);
      }
      
      // If the backend returned a direct url immediately
      if (data.url && !data.operationName) {
        return data.url;
      }

      // Otherwise, we received an operationName and we poll the status endpoint
      const operationName = data.operationName;
      if (!operationName) {
        throw new Error("Failed to receive operationName for video generation.");
      }

      console.log("Successfully started video generation. Polling operation:", operationName);
      let done = false;
      let finalUrl = "";
      let pollTransientErrors = 0;

      while (!done) {
        await new Promise(resolve => setTimeout(resolve, 5000));

        const statusResponse = await fetch('/api/generate-video-status', {
          method: 'POST',
          headers,
          body: JSON.stringify({ operationName })
        });

        const statusData = await safeParseJson(statusResponse);

        if (!statusResponse.ok) {
          pollTransientErrors++;
          if (pollTransientErrors <= 5 && (statusResponse.status >= 500 || statusData.error?.includes('CapacityError'))) {
            console.warn(`Transient status poll error (${statusResponse.status}), continuing to poll...`);
            continue;
          }
          throw new Error(`فشل التحقق من حالة الفيديو: ${statusData.error || 'Unknown error'}`);
        }

        pollTransientErrors = 0;

        if (statusData.error) {
          throw new Error(statusData.error);
        }

        if (statusData.done) {
          done = true;
          finalUrl = statusData.url;
        }
      }

      return finalUrl;
    } catch (error: any) {
      const isDepletedCredits = error.message?.includes('402') || error.message?.includes('credits are depleted');
      if (isDepletedCredits) {
        throw new Error("نفدت أرصدة الدفع المسبق (402) لمفتاح Gemini API لتوليد الفيديو. يرجى تحديث المفتاح في الإعدادات أو شحن الرصيد.");
      }
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك لتوليد الفيديوهات. يرجى التحقق من الفوترة أو استخدام مفتاح آخر.");
      }
      const isCapacityError = error.message?.includes('CapacityError') || 
                              error.message?.includes('code":14') || 
                              error.message?.includes('high demand') ||
                              error.message?.includes('429') ||
                              error.message?.includes('502') ||
                              error.message?.includes('504') ||
                              error.message?.includes('503');
                              
      if (isCapacityError && attempt < maxRetries - 1) {
        attempt++;
        const backoffTime = Math.pow(2, attempt) * 5000 + Math.random() * 2000; 
        console.log(`High demand. Retrying in ${Math.round(backoffTime/1000)}s...`);
        await new Promise(resolve => setTimeout(resolve, backoffTime));
        continue;
      }
      
      if (isCapacityError) {
        throw new Error("عذراً، هناك ضغط كبير على خوادم توليد الفيديو حالياً. يرجى المحاولة مرة أخرى لاحقاً.");
      }
      throw error;
    }
  }
  
  throw new Error("فشل توليد الفيديو بعد عدة محاولات.");
}

export async function generateSchedule(posts: any[], platforms: string[], startDate?: string, endDate?: string, maxRetries = 3) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();

  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }

      const response = await fetch('/api/generate-schedule', {
        method: 'POST',
        headers,
        body: JSON.stringify({ posts, platforms, startDate, endDate })
      });
      
      const data = await safeParseJson(response);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate schedule');
      }
      
      return data;
    } catch (error: any) {
      console.warn(`Error generating schedule (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك. يرجى التحقق من الفوترة في Google AI Studio أو استخدام مفتاح آخر.");
      }
      
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
                              error.message?.includes('502') ||
                              error.message?.includes('504') ||
                              error.message?.includes('CapacityError') ||
                              error.message?.includes('high demand');
                              
      if (isCapacityError && attempt < maxRetries - 1) {
        attempt++;
        const backoffTime = Math.pow(2, attempt) * 1000 + Math.random() * 1000;
        console.log(`High demand for schedule generation. Retrying in ${Math.round(backoffTime/1000)}s...`);
        await new Promise(resolve => setTimeout(resolve, backoffTime));
        continue;
      }
      
      if (isCapacityError) {
        throw new Error("عذراً، هناك ضغط كبير على خوادم الذكاء الاصطناعي حالياً. يرجى المحاولة مرة أخرى لاحقاً.");
      }
      throw error;
    }
  }
  throw new Error("فشل توليد الجدول بعد عدة محاولات.");
}
