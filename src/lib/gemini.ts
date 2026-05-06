import { GoogleGenAI, Type } from "@google/genai";
import { auth, db } from "./firebase";
import { doc, getDoc } from "firebase/firestore";

async function getUserApiKey(): Promise<string | null> {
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

export async function generatePostContent(productName: string, productDescription: string, platforms: string[], brandGuidelines: string, productCategory?: string, recentDimensions?: string, maxRetries = 3) {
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
        body: JSON.stringify({ productName, productDescription, platforms, brandGuidelines, productCategory, recentDimensions })
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to generate post content');
      }
      
      return await response.json();
    } catch (error: any) {
      console.error(`Error generating post content (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك. يرجى التحقق من الفوترة في Google AI Studio أو استخدام مفتاح آخر.");
      }
      
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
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

export async function generateSeedancePrompts(productName: string, productDescription: string, maxRetries = 3) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();
  
  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }
      
      const response = await fetch('/api/generate-seedance-prompts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ productName, productDescription })
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to generate Seedance prompts');
      }
      
      return await response.json();
    } catch (error: any) {
      console.error(`Error generating Seedance prompts (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك. يرجى التحقق من الفوترة في Google AI Studio أو استخدام مفتاح آخر.");
      }
      
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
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

export async function generateImage(prompt: string, aspectRatio: "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "9:16" | "16:9" | "21:9" = "9:16", referenceImageBase64?: string, maxRetries = 3) {
  let attempt = 0;
  const userApiKey = await getUserApiKey();

  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }

      const response = await fetch('/api/generate-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt, aspectRatio, referenceImageBase64 })
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to generate image');
      }
      
      const data = await response.json();
      return data.url;
    } catch (error: any) {
      console.error(`Error generating image (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك لتوليد الصور. يرجى التحقق من الفوترة أو استخدام مفتاح آخر.");
      }
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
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

export async function generateVideo(imageBytesBase64: string, prompt?: string, aspectRatio: "16:9" | "9:16" = "9:16", maxRetries = 3, videoModel: 'veo3.1' | 'seedance2.0' = 'veo3.1') {
  let attempt = 0;
  const userApiKey = await getUserApiKey();
  
  while (attempt < maxRetries) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userApiKey) {
        headers['x-user-api-key'] = userApiKey;
      }

      const endpoint = videoModel === 'seedance2.0' ? '/api/generate-video-fal' : '/api/generate-video';

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ imageBytesBase64, prompt, aspectRatio })
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        const errorStr = errorData.error || 'Failed to generate video';
        if (errorStr.includes('"code":14') || errorStr.includes('high demand') || errorStr.includes('429')) {
          throw new Error(`CapacityError: ${errorStr}`);
        }
        throw new Error(`Video generation failed: ${errorStr}`);
      }
      
      const data = await response.json();
      return data.url;
    } catch (error: any) {
      console.error(`Error generating video (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك لتوليد الفيديوهات. نموذج Veo 3.1 يتطلب حصة إضافية. يرجى التحقق من الفوترة أو استخدام مفتاح آخر.");
      }
      const isCapacityError = error.message?.includes('CapacityError') || 
                              error.message?.includes('code":14') || 
                              error.message?.includes('high demand') ||
                              error.message?.includes('429') ||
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
      
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to generate schedule');
      }
      
      return await response.json();
    } catch (error: any) {
      console.error(`Error generating schedule (attempt ${attempt + 1}/${maxRetries}):`, error);
      
      const isQuotaError = error.message?.includes('RESOURCE_EXHAUSTED') || error.message?.includes('quota');
      if (isQuotaError) {
        throw new Error("لقد استنفدت رصيد/حصة (Quota) مفتاح API الخاص بك. يرجى التحقق من الفوترة في Google AI Studio أو استخدام مفتاح آخر.");
      }
      
      const isCapacityError = error.message?.includes('429') || 
                              error.message?.includes('503') || 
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
