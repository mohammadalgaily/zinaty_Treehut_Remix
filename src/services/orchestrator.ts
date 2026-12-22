import { GoogleGenAI } from '@google/genai';
import { generatePostContent, generateImage, generateVideo, generateSchedule, generateSeedancePrompts } from '../lib/gemini';
import { db, auth } from '../lib/firebase';
import { collection, addDoc, updateDoc, doc } from 'firebase/firestore';
import { recordTemplateUsage } from '../lib/templateUtils';

export interface TemplateProductPair {
  templateId: string;
  templateName: string;
  templateCode?: string;
  product: any;
}

export interface OrchestrationContext {
  campaignId: string;
  products: any[];
  platforms: string[];
  numPosts: number;
  aspectRatio: "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "9:16" | "16:9" | "21:9";
  brandGuidelines: string;
  reviewPrompts: boolean;
  autoGenerateVideo?: boolean;
  engine?: 'standard' | 'seedance';
  imageModel?: string;
  videoModel?: string;
  additionalInstructions?: string;
  startDate?: string;
  endDate?: string;
  templateSelectionMode?: 'auto' | 'pool' | 'per-post' | 'template-first';
  allowedTemplateIds?: string[];
  templateProductPairs?: TemplateProductPair[];
  onProgress: (progress: { current: number; total: number; status: string }) => void;
  onPromptsGenerated?: (prompts: any[]) => void;
}

// Agent 1: Content Strategist (Generates Prompts)
export const contentAgent = async (context: OrchestrationContext) => {
  const { products, platforms, numPosts, brandGuidelines, onProgress } = context;
  const prompts = [];
  let current = 0;
  const total = products.length * numPosts;
  let lastError = null;
  const recentDimensions: string[] = [];

  for (const product of products) {
    for (let i = 0; i < numPosts; i++) {
      current++;
      onProgress({ current, total, status: `جاري توليد أفكار للمنتج ${product.name}...` });
      
      try {
        const content = await generatePostContent(
          product.name, 
          product.description, 
          platforms, 
          brandGuidelines,
          product.category,
          recentDimensions.length > 0 ? JSON.stringify(recentDimensions) : 'none',
          3,
          context.additionalInstructions
        );
        
        if (content.dimension) {
          recentDimensions.push(content.dimension);
          // Keep only the last 5 dimensions to ensure rotation without running out of options
          if (recentDimensions.length > 5) {
            recentDimensions.shift();
          }
        }

        prompts.push({
          id: `temp-${Date.now()}-${Math.random()}`,
          productId: product.id,
          productName: product.name,
          platform: platforms.join(', '),
          productImage: product.imageUrls?.[0] || product.imageUrl || undefined,
          ...content
        });
      } catch (error: any) {
        console.error("Content Agent Error:", error);
        lastError = error;
      }
    }
  }

  if (prompts.length === 0 && lastError) {
    throw lastError;
  }

  return prompts;
};

// Seedance / Omni Director
export const seedanceDirector = async (context: OrchestrationContext) => {
  const { products, platforms, numPosts, onProgress, templateProductPairs, allowedTemplateIds } = context;
  const prompts = [];
  let current = 0;
  let lastError = null;
  const modelLabel = (context.videoModel === 'seedance-2.5' || context.videoModel === 'seedance-2.0')
    ? 'Seedance 2.5'
    : 'Gemini Omni Flash 1.2';

  // Path A: Explicit Template-Product Pairs (Template-First Mode or Per-Post Assignment)
  if (templateProductPairs && templateProductPairs.length > 0) {
    const total = templateProductPairs.length;
    for (const pair of templateProductPairs) {
      current++;
      const product = pair.product;
      onProgress({ current, total, status: `تطبيق القالب "${pair.templateName}" على المنتج ${product.name}...` });

      try {
        const content = await generateSeedancePrompts(
          product.name,
          product.description,
          3,
          context.additionalInstructions,
          product.category,
          [],
          context.videoModel,
          pair.templateId,
          allowedTemplateIds
        );

        prompts.push({
          id: `temp-${Date.now()}-${Math.random()}`,
          productId: product.id,
          productName: product.name,
          productCategory: product.category,
          productDescription: product.description,
          platform: platforms.join(', '),
          productImage: product.imageUrls?.[0] || product.imageUrl || product.images?.[0]?.local_path || product.images?.[0]?.remote_url || undefined,
          selectedTemplateId: content.selectedTemplateId || pair.templateId,
          selectedTemplateName: content.selectedTemplateName || pair.templateName,
          templateCode: content.templateCode || pair.templateCode || '',
          videoModel: context.videoModel || 'gemini-omni-1.2-flash',
          ...content
        });
      } catch (error: any) {
        console.error("Seedance Director Pair Error:", error);
        lastError = error;
      }
    }

    if (prompts.length === 0 && lastError) {
      throw lastError;
    }
    return prompts;
  }

  // Path B: Product-First Mode (Auto AI Pick or Selected Pool)
  const total = products.length * numPosts;
  for (const product of products) {
    const usedTemplates: string[] = [];
    for (let i = 0; i < numPosts; i++) {
      current++;
      onProgress({ current, total, status: `إنشاء عبر ${modelLabel} للمنتج ${product.name}...` });
      
      try {
        const content = await generateSeedancePrompts(
          product.name, 
          product.description, 
          3, 
          context.additionalInstructions,
          product.category,
          usedTemplates,
          context.videoModel,
          undefined,
          allowedTemplateIds
        );
        
        // Track the selected template name to exclude/rotate it in subsequent posts
        const tplName = content?.selectedTemplateName || (content?.dimension && content.dimension.includes('Template: ') ? content.dimension.split('Template: ')[1] : null);
        if (tplName && !usedTemplates.includes(tplName)) {
          usedTemplates.push(tplName);
        }
        
        prompts.push({
          id: `temp-${Date.now()}-${Math.random()}`,
          productId: product.id,
          productName: product.name,
          productCategory: product.category,
          productDescription: product.description,
          platform: platforms.join(', '),
          productImage: product.imageUrls?.[0] || product.imageUrl || product.images?.[0]?.local_path || product.images?.[0]?.remote_url || undefined,
          videoModel: context.videoModel || 'gemini-omni-1.2-flash',
          ...content
        });
      } catch (error: any) {
        console.error("Seedance Director Error:", error);
        lastError = error;
      }
    }
  }

  if (prompts.length === 0 && lastError) {
    throw lastError;
  }

  return prompts;
};

// Agent 2: Media Creator (Generates Images/Videos)
export const mediaAgent = async (prompts: any[], context: OrchestrationContext) => {
  const { campaignId, aspectRatio, onProgress } = context;
  const createdPosts = [];
  let current = 0;
  const total = prompts.length;

  for (const prompt of prompts) {
    current++;
    onProgress({ current, total, status: `جاري توليد الصورة الافتتاحية للمنشور ${current} من ${total}...` });
    
    const postType = prompt.videoPrompt ? 'video' : 'image';
    let mediaUrl = '';
    let status = 'draft';
    let imageGeneratedAt = '';
    
    try {
      // Always generate image first (it serves as the final image or the starting frame for video)
      mediaUrl = await generateImage(prompt.imagePrompt, aspectRatio, prompt.productImage, 3, context.imageModel);
      imageGeneratedAt = new Date().toISOString();
    } catch (error) {
      console.error("Media Agent Error:", error);
      status = 'failed';
    }

    const nowIso = new Date().toISOString();
    const resolvedTemplateId = prompt.selectedTemplateId || prompt.templateId || '';
    const resolvedTemplateName = prompt.selectedTemplateName || prompt.templateName || '';
    const resolvedTemplateCode = prompt.templateCode || '';
    const effectiveVideoModel =
      prompt.videoModel ||
      context.videoModel ||
      (resolvedTemplateCode.toUpperCase().startsWith('SD25') ? 'seedance-2.5' : 'gemini-omni-1.2-flash');

    try {
      const postRef = await addDoc(collection(db, 'posts'), {
        campaignId,
        productId: prompt.productId,
        productName: prompt.productName || '',
        platform: prompt.platform,
        type: postType,
        idea: prompt.idea,
        scenario: prompt.scenario || '',
        script: prompt.script || '',
        imagePrompt: prompt.imagePrompt,
        videoPrompt: prompt.videoPrompt || '',
        ...(prompt.durationSeconds != null ? { durationSeconds: prompt.durationSeconds } : {}),
        imageModel: context.imageModel || '',
        videoModel: effectiveVideoModel,
        templateId: resolvedTemplateId,
        templateName: resolvedTemplateName,
        templateCode: resolvedTemplateCode,
        imageUrl: mediaUrl,
        imageGeneratedAt: imageGeneratedAt || nowIso,
        videoUrl: '',
        videoStatus: postType === 'video' ? (context.autoGenerateVideo && mediaUrl ? 'generating' : 'pending') : null,
        status: status,
        createdAt: nowIso,
        authorId: auth.currentUser?.uid
      });

      if (resolvedTemplateId) {
        recordTemplateUsage(resolvedTemplateId).catch(() => {});
      }

      let finalVideoUrl = '';
      let finalVideoStatus = postType === 'video' ? 'pending' : null;
      let videoGeneratedAt = '';

      if (context.autoGenerateVideo && postType === 'video' && mediaUrl && status !== 'failed') {
        onProgress({ current, total, status: `جاري توليد الفيديو للمنشور ${current} من ${total}...` });
        try {
          const videoAspectRatio = aspectRatio === '16:9' ? '16:9' : '9:16';
          finalVideoUrl = await generateVideo(
            mediaUrl,
            prompt.videoPrompt,
            videoAspectRatio,
            3,
            effectiveVideoModel,
            postRef.id,
            prompt.durationSeconds
          );
          videoGeneratedAt = new Date().toISOString();
          finalVideoStatus = 'completed';
          await updateDoc(doc(db, 'posts', postRef.id), {
            videoUrl: finalVideoUrl,
            videoStatus: 'completed',
            videoGeneratedAt
          });
        } catch (vidErr) {
          console.error("Auto Video Generation Error in mediaAgent:", vidErr);
          finalVideoStatus = 'failed';
          try {
            await updateDoc(doc(db, 'posts', postRef.id), { videoStatus: 'failed' });
          } catch (e) {}
        }
      }

      createdPosts.push({
        ...prompt,
        id: postRef.id,
        templateId: resolvedTemplateId,
        templateName: resolvedTemplateName,
        templateCode: resolvedTemplateCode,
        type: postType,
        status,
        imageUrl: mediaUrl,
        imageGeneratedAt: imageGeneratedAt || nowIso,
        videoUrl: finalVideoUrl,
        videoStatus: finalVideoStatus,
        videoGeneratedAt
      });
    } catch (dbError: any) {
      console.error("Error saving post to DB:", dbError);
      if (dbError.message?.includes('quota') || dbError.code === 'resource-exhausted' || dbError.message?.includes('resource-exhausted')) {
        throw new Error("تجاوزت الحد اليومي لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً أو ترقية خطة Firebase.");
      }
    }
  }
  return createdPosts;
};

// Agent 3: Scheduling Manager (Generates Schedule)
export const schedulingAgent = async (posts: any[], platforms: string[], context: OrchestrationContext) => {
  const { onProgress } = context;
  const successfulPosts = posts.filter(p => p.status !== 'failed');
  
  if (successfulPosts.length === 0) {
    console.log("No successful posts to schedule.");
    return true;
  }
  
  onProgress({ current: successfulPosts.length, total: successfulPosts.length, status: 'جاري جدولة المنشورات بالذكاء الاصطناعي...' });
  
  try {
    const schedule = await generateSchedule(successfulPosts, platforms, context.startDate, context.endDate);
    for (const item of schedule) {
      try {
        await updateDoc(doc(db, 'posts', item.postId), {
          scheduledDate: item.scheduledDate,
          status: 'scheduled'
        });
      } catch (dbError: any) {
        console.error("Error updating post schedule in DB:", dbError);
        if (dbError.message?.includes('quota') || dbError.code === 'resource-exhausted' || dbError.message?.includes('resource-exhausted')) {
          throw new Error("تجاوزت الحد اليومي لقاعدة البيانات (Firebase Quota). يرجى المحاولة غداً أو ترقية خطة Firebase.");
        }
      }
    }
    return true;
  } catch (error) {
    console.error("Scheduling Agent Error:", error);
    return false;
  }
};

// The Orchestrator
export const runOrchestrator = async (context: OrchestrationContext) => {
  const { campaignId, reviewPrompts, onPromptsGenerated } = context;
  
  try {
    // Step 1: Content Generation (Now using Seedance Director by default)
    const prompts = await seedanceDirector(context);
    
    if (reviewPrompts && onPromptsGenerated) {
      // Pause for human review
      onPromptsGenerated(prompts);
      return { status: 'paused_for_review', prompts };
    }

    // Step 2: Media Generation
    const createdPosts = await mediaAgent(prompts, context);

    // Step 3: Scheduling
    if (createdPosts.length > 0) {
      if (context.startDate && context.endDate) {
        await schedulingAgent(createdPosts, context.platforms, context);
      } else {
        for (const post of createdPosts) {
          try {
            await updateDoc(doc(db, 'posts', post.id), { status: 'draft' });
          } catch (e) {}
        }
      }
    }

    // Finalize Campaign
    try {
      await updateDoc(doc(db, 'campaigns', campaignId), { status: 'completed' });
    } catch (dbError: any) {
      console.error("Error finalizing campaign:", dbError);
    }
    return { status: 'completed' };

  } catch (error) {
    console.error("Orchestrator Error:", error);
    try {
      await updateDoc(doc(db, 'campaigns', campaignId), { status: 'failed' });
    } catch (e) {}
    throw error;
  }
};

export const resumeOrchestrator = async (prompts: any[], context: OrchestrationContext) => {
  try {
    // Step 2: Media Generation
    const createdPosts = await mediaAgent(prompts, context);

    // Step 3: Scheduling
    if (createdPosts.length > 0) {
      if (context.startDate && context.endDate) {
        await schedulingAgent(createdPosts, context.platforms, context);
      } else {
        for (const post of createdPosts) {
          try {
            await updateDoc(doc(db, 'posts', post.id), { status: 'draft' });
          } catch (e) {}
        }
      }
    }

    // Finalize Campaign
    try {
      await updateDoc(doc(db, 'campaigns', context.campaignId), { status: 'completed' });
    } catch (dbError: any) {
      console.error("Error finalizing campaign:", dbError);
    }
    return { status: 'completed' };
  } catch (error) {
    console.error("Orchestrator Resume Error:", error);
    try {
      await updateDoc(doc(db, 'campaigns', context.campaignId), { status: 'failed' });
    } catch (e) {}
    throw error;
  }
};
