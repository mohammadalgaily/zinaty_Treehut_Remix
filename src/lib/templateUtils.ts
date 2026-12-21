/**
 * @file templateUtils.ts
 * @description Shared utilities for parsing template structure, extracting metadata
 * (template code, target duration, shot count, required variables, separated Image/Video prompts),
 * managing template version history, and synchronizing usage & rating telemetry with Firestore.
 */

import { doc, getDoc, updateDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { db } from './firebase';

export interface TemplateVersionEntry {
  version: number;
  instruction: string;
  name: string;
  category: string;
  savedAt: string;
  updatedAt?: string;
  changeNote?: string;
}

export interface ParsedTemplateMetadata {
  templateCode: string;
  targetDurationSec: number;
  shotCount: number;
  requiredVariables: string[];
  parsedImagePrompt: string;
  parsedVideoPrompt: string;
  modelPipeline: 'seedance-2.5' | 'omni-flash';
}

export interface EnrichedTemplate extends ParsedTemplateMetadata {
  id: string;
  name: string;
  category: string;
  instruction: string;
  group?: 'universal' | 'seedance' | 'omni';
  tags?: string[];
  status?: 'published' | 'draft';
  active?: boolean;
  // Telemetry & usage tracking
  usageCount?: number;
  lastUsedAt?: string;
  imageAvgRating?: number;
  videoAvgRating?: number;
  ratedPostsCount?: number;
  // Versioning
  version?: number;
  versionHistory?: TemplateVersionEntry[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RoadmapFeatureItem {
  id: string;
  code: string;
  title: string;
  stage: 'implemented' | 'in_progress' | 'planned';
  phaseLabel: string;
  summary: string;
  dependencies?: string[];
}

export interface FeedbackTagOption {
  id: string;
  label: string;
}

/**
 * Standard Product Roadmap Registry
 * Kept in sync with root /ROADMAP.md
 */
export const ROADMAP_FEATURES: RoadmapFeatureItem[] = [
  {
    id: 'template-first-workflow',
    code: 'RM-01',
    title: 'مسار الإنتاج الموجه بالقوالب (Template-First Production & Testing)',
    stage: 'implemented',
    phaseLabel: 'مُفعّل (Phase 1)',
    summary: 'البدء باختيار قالب أو عدة قوالب ثم تعيين المنتجات المستهدفة لكل قالب، مع فرض تطابق الصورة الافتتاحية (T=0) مع الفيديو.'
  },
  {
    id: 'template-usage-and-feedback',
    code: 'RM-02',
    title: 'تتبع استخدام القوالب وتقييم الصورة والفيديو بشكل مستقل',
    stage: 'implemented',
    phaseLabel: 'مُفعّل (Phase 1)',
    summary: 'توثيق عدد مرات استخدام كل قالب، وحفظ تقييمات النجوم والوسوم التشخيصية والتعليقات للصورة الافتتاحية والفيديو كلٌ على حدة.'
  },
  {
    id: 'template-version-history',
    code: 'RM-03',
    title: 'سجل إصدارات القوالب واستعادة النسخ السابقة (Version History & Restore)',
    stage: 'implemented',
    phaseLabel: 'مُفعّل (Phase 1)',
    summary: 'حفظ تلقائي لنسخ القالب السابقة عند كل تعديل مع إمكانية معاينة الفروقات واستعادة أي إصدار سابق بضغطة زر.'
  },
  {
    id: 'multimodal-quality-analysis',
    code: 'RM-04',
    title: 'تحليل الجودة متعدد الوسائط بالذكاء الاصطناعي (Multimodal Quality Audit)',
    stage: 'planned',
    phaseLabel: 'قريباً — خارطة الطريق (Phase 2)',
    summary: 'فحص آلي للصور والفيديوهات المولدة مقارنة بصورة المنتج المرجعية ونص القالب لتقييم دقة العبوة والملصق وفيزياء الحركة.'
  },
  {
    id: 'feedback-driven-optimization',
    code: 'RM-05',
    title: 'تحسين القوالب التفاعلي المبني على تقييمات الإنتاج (Iterative Feedback Optimizer)',
    stage: 'planned',
    phaseLabel: 'قريباً — خارطة الطريق (Phase 2)',
    summary: 'وكيل ذكي يجمع تقييمات الصور والفيديوهات وتعليقات المستخدمين ونتائج فحص الجودة لاقتراح تحسينات تفاعلية متدرجة على القالب.'
  }
];

export const IMAGE_FEEDBACK_TAGS: FeedbackTagOption[] = [
  { id: 'img_pack_accurate', label: 'تطابق ممتاز للعبوة' },
  { id: 'img_lighting_good', label: 'إضاءة وتكوين ممتاز' },
  { id: 'img_props_cohesive', label: 'مكونات عطرية متناسقة' },
  { id: 'img_label_distorted', label: 'تشوه في الملصق أو الكتابة' },
  { id: 'img_shape_mismatch', label: 'اختلاف شكل العبوة' },
  { id: 'img_bg_inconsistent', label: 'خلفية غير متناسقة' }
];

export const VIDEO_FEEDBACK_TAGS: FeedbackTagOption[] = [
  { id: 'vid_smooth_motion', label: 'حركة انسيابية واقعية' },
  { id: 'vid_texture_physics', label: 'فيزياء ملمس ممتازة' },
  { id: 'vid_clean_cuts', label: 'انتقالات مشاهد متقنة' },
  { id: 'vid_hand_lid_glitch', label: 'خلل في حركة اليد أو الغطاء' },
  { id: 'vid_pack_morphing', label: 'تغير شكل المنتج أثناء الحركة' },
  { id: 'vid_pacing_issue', label: 'سرعة المشاهد غير متوازنة' }
];

/**
 * Determines whether a template belongs to the Seedance 2.5 pipeline.
 */
export function isSeedance25Template(t: Partial<EnrichedTemplate>): boolean {
  return (
    t.group === 'seedance' ||
    (typeof t.name === 'string' && (/seedance25/i.test(t.name) || /sd25-\d+/i.test(t.name))) ||
    (typeof t.instruction === 'string' && (/SD25-\d+/i.test(t.instruction) || /Final duration:\s*\d+\s*seconds/i.test(t.instruction)))
  );
}

/**
 * Deterministically parses a template's raw instruction text into structured metadata
 * without mutating the underlying verbatim instruction string.
 */
export function parseTemplateMetadata(template: Partial<EnrichedTemplate>): EnrichedTemplate {
  const raw = template.instruction || '';
  const isSd25 = isSeedance25Template(template);
  const modelPipeline: 'seedance-2.5' | 'omni-flash' = isSd25 ? 'seedance-2.5' : 'omni-flash';

  // 1. Extract Template Code (e.g., SD25-01 or OMNI-01)
  let templateCode = template.templateCode || '';
  if (!templateCode) {
    const sdMatch = raw.match(/(SD25-\d+)/i) || (template.name || '').match(/(SD25-\d+)/i);
    if (sdMatch && sdMatch[1]) {
      templateCode = sdMatch[1].toUpperCase();
    } else if (template.name) {
      const numMatch = template.name.match(/(\d+)/);
      const prefix = isSd25 ? 'SD25' : 'OMNI';
      templateCode = numMatch ? `${prefix}-${numMatch[1].padStart(2, '0')}` : prefix;
    } else {
      templateCode = isSd25 ? 'SD25' : 'OMNI';
    }
  }

  // 2. Extract Target Duration in Seconds
  let targetDurationSec = template.targetDurationSec || (isSd25 ? 18 : 10);
  const durMatch =
    raw.match(/Final duration:\s*(\d+)\s*seconds?/i) ||
    raw.match(/Target duration:\s*(\d+)\s*seconds?/i) ||
    raw.match(/Generate a\s*(\d+)-second ad/i) ||
    raw.match(/(\d+)-second\s+(?:UGC|skincare|loop|video|ad)/i) ||
    (template.name || '').match(/·\s*(\d+)s\b/i);
  if (durMatch && durMatch[1]) {
    const parsed = parseInt(durMatch[1], 10);
    if (!isNaN(parsed) && parsed > 0) {
      targetDurationSec = parsed;
    }
  } else {
    const tsMatches = [...raw.matchAll(/\[\d+:\d+\s*[–-]\s*\d+:(\d+)\]/g)];
    if (tsMatches.length > 0) {
      const lastSec = parseInt(tsMatches[tsMatches.length - 1][1], 10);
      if (!isNaN(lastSec) && lastSec > 0) {
        targetDurationSec = lastSec;
      }
    } else {
      const pipeTsMatches = [...raw.matchAll(/(?:^|\n)\s*\d+(?:\.\d+)?\s*[–-]\s*(\d+(?:\.\d+)?)s\s*\|/g)];
      if (pipeTsMatches.length > 0) {
        const lastSec = Math.ceil(parseFloat(pipeTsMatches[pipeTsMatches.length - 1][1]));
        if (!isNaN(lastSec) && lastSec > 0) {
          targetDurationSec = lastSec;
        }
      }
    }
  }

  // 3. Extract Shot / Beat Count
  const shotMatches = [
    ...raw.matchAll(/\[\d+:\d+\s*[–-]\s*\d+:\d+\]/g),
    ...raw.matchAll(/\d+:\d+\s*[–-]\s*\d+:\d+\s*\|/g),
    ...raw.matchAll(/(?:^|\n)\s*\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?s\s*\|/g)
  ];
  const shotCount = shotMatches.length > 0 ? shotMatches.length : (isSd25 ? 5 : 4);

  // 4. Extract Required Variables ({{VAR}} and [VAR])
  const varsSet = new Set<string>();
  const doubleBraceMatches = [...raw.matchAll(/\{\{\s*([A-Z0-9_]+)\s*\}\}/gi)];
  doubleBraceMatches.forEach(m => varsSet.add(`{{${m[1].toUpperCase()}}}`));

  const bracketMatches = [...raw.matchAll(/\[([A-Z_]{3,})\]/g)];
  bracketMatches.forEach(m => {
    const token = m[1];
    if (!token.startsWith('0')) {
      varsSet.add(`[${token}]`);
    }
  });

  // 5. Extract Separated Image Prompt & Video Prompt blocks for clean UI preview
  const stripCodeFences = (s: string) => s.replace(/^```(?:text|markdown)?\s*\r?\n?/i, '').replace(/\r?\n?```\s*$/i, '').trim();
  let parsedImagePrompt = '';
  let parsedVideoPrompt = '';

  const sdImageMatch =
    raw.match(/IMAGE PROMPT[\s\S]*?:\n([\s\S]*?)(?=\nVIDEO PROMPT|$)/i) ||
    raw.match(/###\s*Opening image prompt\s*\r?\n+([\s\S]*?)(?=\r?\n+###\s*Video prompt|$)/i);
  const sdVideoMatch =
    raw.match(/VIDEO PROMPT[\s\S]*?:\n([\s\S]*)$/i) ||
    raw.match(/###\s*Video prompt\s*\r?\n+([\s\S]*)$/i);

  if (sdImageMatch || sdVideoMatch) {
    parsedImagePrompt = stripCodeFences(sdImageMatch?.[1] || '');
    parsedVideoPrompt = stripCodeFences(sdVideoMatch?.[1] || '');
  } else {
    const omniImgMatch =
      raw.match(/1\.\s*Construct the Image Prompt[\s\S]*?:\n([\s\S]*?)(?=\n\n|\nMake sure|\n2\.|$)/i) ||
      raw.match(/Image Prompt[\s\S]*?:\n([\s\S]*?)(?=\n2\.|\nVideo Prompt|$)/i);
    const omniVidMatch =
      raw.match(/2\.\s*The Video Prompt[\s\S]*?:\n([\s\S]*)$/i) ||
      raw.match(/Video Prompt[\s\S]*?:\n([\s\S]*)$/i);

    parsedImagePrompt = (omniImgMatch?.[1] || raw).trim().replace(/^"|"$/g, '');
    parsedVideoPrompt = (omniVidMatch?.[1] || '').trim().replace(/^"|"$/g, '');
  }

  return {
    ...template,
    id: template.id || '',
    name: template.name || '',
    category: template.category || 'عام',
    instruction: raw,
    templateCode,
    targetDurationSec,
    shotCount,
    requiredVariables: Array.from(varsSet),
    parsedImagePrompt,
    parsedVideoPrompt,
    modelPipeline
  };
}

/**
 * Increments a template's usageCount and updates lastUsedAt in Firestore when used in production.
 */
export async function recordTemplateUsage(templateId?: string): Promise<void> {
  if (!templateId) return;
  try {
    const tplRef = doc(db, 'seedanceTemplates', templateId);
    const snap = await getDoc(tplRef);
    if (!snap.exists()) return;
    const data = snap.data();
    const currentCount = typeof data.usageCount === 'number' ? data.usageCount : 0;
    await updateDoc(tplRef, {
      usageCount: currentCount + 1,
      lastUsedAt: new Date().toISOString()
    });
  } catch (err) {
    console.warn('[templateUtils] Failed to record template usage:', err);
  }
}

/**
 * Recalculates and updates a template's average Image Rating, Video Rating, and Rated Posts Count
 * based on all posts linked to that templateId or templateName.
 */
export async function syncTemplateFeedbackStats(templateId?: string, templateName?: string): Promise<void> {
  if (!templateId && !templateName) return;
  try {
    let targetTemplateId = templateId;
    if (!targetTemplateId && templateName) {
      const tSnap = await getDocs(collection(db, 'seedanceTemplates'));
      const found = tSnap.docs.find(
        d => (d.data().name || '').trim().toLowerCase() === templateName.trim().toLowerCase()
      );
      if (found) targetTemplateId = found.id;
    }
    if (!targetTemplateId) return;

    const postsSnap = await getDocs(collection(db, 'posts'));
    const matchingPosts = postsSnap.docs
      .map(d => d.data())
      .filter(p =>
        (targetTemplateId && p.templateId === targetTemplateId) ||
        (templateName && p.templateName === templateName) ||
        (templateName && typeof p.dimension === 'string' && p.dimension.includes(templateName))
      );

    const imageRatings = matchingPosts
      .map(p => p.imageRating)
      .filter((r): r is number => typeof r === 'number' && r >= 1 && r <= 5);
    const videoRatings = matchingPosts
      .map(p => p.videoRating)
      .filter((r): r is number => typeof r === 'number' && r >= 1 && r <= 5);

    const imageAvgRating =
      imageRatings.length > 0
        ? Number((imageRatings.reduce((a, b) => a + b, 0) / imageRatings.length).toFixed(2))
        : 0;
    const videoAvgRating =
      videoRatings.length > 0
        ? Number((videoRatings.reduce((a, b) => a + b, 0) / videoRatings.length).toFixed(2))
        : 0;

    const ratedPostsCount = matchingPosts.filter(
      p => typeof p.imageRating === 'number' || typeof p.videoRating === 'number' || p.imageFeedback || p.videoFeedback
    ).length;

    await updateDoc(doc(db, 'seedanceTemplates', targetTemplateId), {
      usageCount: Math.max(matchingPosts.length, 1),
      imageAvgRating,
      videoAvgRating,
      ratedPostsCount,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    console.warn('[templateUtils] Failed to sync template feedback stats:', err);
  }
}
