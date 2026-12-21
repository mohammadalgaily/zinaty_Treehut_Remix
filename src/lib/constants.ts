
export const IMAGE_MODELS = [
  { id: 'gemini-3.1-flash-image-preview', name: 'Gemini 3.1 Flash Image (Nano Banana 2)', desc: 'دقة عالية (512px إلى 4K) وجودة احترافية' },
  { id: 'gemini-2.5-flash-image', name: 'Gemini 2.5 Flash Image', desc: 'جودة عامة وسرعة عالية' },
];

export const VIDEO_MODELS = [
  { id: 'gemini-omni-1.2-flash', name: 'Gemini Omni Flash 1.2', desc: 'توليد وتحريك فيديو عالي الجودة ومتعدد الوسائط حتى 15 ثانية (Google)' },
  { id: 'seedance-2.5', name: 'Seedance 2.5', desc: 'محرك تحريك سينمائي متعدد المشاهد بمدد 12–28 ثانية (ByteDance / Fal AI)' },
];

export const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-image-preview';
export const DEFAULT_VIDEO_MODEL = 'gemini-omni-1.2-flash';

export function isSeedanceVideoModel(model?: string | null): boolean {
  return model === 'seedance-2.5' || model === 'seedance-2.0';
}

export function normalizeVideoModel(model?: string | null): string {
  if (!model) return DEFAULT_VIDEO_MODEL;
  if (model === 'gemini-omni-flash-preview' || model === 'gemini-omni-1.2-flash') {
    return 'gemini-omni-1.2-flash';
  }
  if (model === 'seedance-2.0' || model === 'seedance-2.5') {
    return 'seedance-2.5';
  }
  return model;
}

export function inferVideoModelFromPost(post?: {
  videoModel?: string | null;
  templateCode?: string | null;
  templateName?: string | null;
  idea?: string | null;
  videoPrompt?: string | null;
} | null): string {
  if (!post) return DEFAULT_VIDEO_MODEL;
  if (post.videoModel && post.videoModel.trim()) {
    return normalizeVideoModel(post.videoModel.trim());
  }
  const code = (post.templateCode || '').toUpperCase();
  const name = (post.templateName || '').toLowerCase();
  const idea = (post.idea || '').toLowerCase();
  const vp = post.videoPrompt || '';
  if (
    code.startsWith('SD25') ||
    name.includes('seedance25') ||
    name.includes('seedance 2.5') ||
    name.includes('sd25-') ||
    idea.includes('seedance 2.5') ||
    /Final duration:\s*(?:1[6-9]|2\d|30)\s*seconds/i.test(vp)
  ) {
    return 'seedance-2.5';
  }
  return DEFAULT_VIDEO_MODEL;
}
