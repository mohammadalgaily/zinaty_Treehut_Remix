import express from "express";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import path from "path";

function getApiKeys(req: express.Request): string[] {
  const userKey = req.headers['x-user-api-key'] as string;
  if (userKey) {
    return userKey.split(',').map(k => k.trim()).filter(k => k.length > 0);
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY environment variable is missing or invalid. Please configure it in the Settings panel.');
  }
  return key.split(',').map(k => k.trim()).filter(k => k.length > 0);
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  // API Routes
  app.post("/api/generate-post-content", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { productName, productCategory, productDescription, platforms, brandGuidelines, recentDimensions } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const platformStr = platforms.join(' و ');
          const prompt = `You are the Master Creative Director for Tree Hut's AI Ad Automation Platform in the Saudi market.
Your goal is to generate a highly creative, narrative-driven campaign concept.

CONTEXT & RESOURCES:
Product Name: ${productName}
Category: ${productCategory || 'العناية بالبشرة'}
Description: ${productDescription}
Target Platforms: ${platformStr}
Brand Guidelines: ${brandGuidelines || 'None'}

You must consult the Product Matrix (implied by the product details above) to pull the exact "Packaging & Opening Mechanics," "Product Texture," and "Application & Usage" data to form the physical reality of the ad. Do not invent new textures or application methods; creatively stage the ones provided.

CORE PRINCIPLES:

1. Brand & Market Laws (Immutable)
- Saudi Modesty Mandate: Female subjects must wear elegant, loose-fitting, opaque clothing covering shoulders, chest, and legs.
- The "Real Skin" Mandate: Skin must feature natural texture, visible pores, and hydration. Strictly ban "plastic," "airbrushed," or "CGI" skin.
- Scentertainment: The focus must always be on the visceral, tactile nature of the product.

2. Utilizing the Product Matrix
- Use the provided product details to stage the physical reality of the ad.

3. The 8-Second Scenario Design
Write a highly descriptive, cinematic 8-second scenario broken into two parts:
- 0:00 - 0:03 (The Hook): Establishing the mood, the subject, and the initial interaction (e.g., opening the jar, pressing the pump).
- 0:03 - 0:08 (The Tactile Payoff): The macro, satisfying application of the product showing the specific texture physics (the goop-pull, the lather) and the resulting skin glow.

4. The "Zero-Contradiction" Prompting Engine
Generate two separate prompts using these strict definitions:
- The Nano Banana 2 Prompt (The Static Stage): This prompt must describe a completely frozen moment in time (T=0:00). It must detail the lighting, the camera lens, the environment, the wardrobe, the product's placement, and the exact pose of the subject. Rule: It must contain ZERO motion verbs.
- The Veo 3.1 Prompt (The Pure Motion): This prompt must assume the static stage is perfectly set. It must ONLY describe what moves. Rule: It must never re-describe the environment, the lighting, the camera angle, or the subject's wardrobe. It should only detail the physics of the product, the movement of the hands, and the shift in the camera (e.g., "Camera pushes in slowly as the hand scoops the dense scrub, pulling it upward to reveal a sticky, stretching texture").

5. Output Format
Output your final response in a clean, readable Markdown format with exactly these clear headings (use ## for headings):

## Creative Concept & Vibe
[Your narrative concept here]

## 8-Second Cinematic Scenario
[Your scenario here]

## Script & Voiceover
[Arabic script/voiceover here]

## Audio & ASMR Profile
[Your audio profile here]

## Nano Banana 2 Image Prompt (Static)
[Your static image prompt here]

## Veo 3.1 Video Prompt (Motion)
[Your motion video prompt here]
`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-pro",
        contents: prompt,
        config: {
          temperature: 0.85,
          topP: 0.9
        }
      });
      
      const text = response.text;
      if (!text) throw new Error("No text returned from Gemini");

      // Parse the Markdown output
      const extractSection = (heading: string) => {
        const regex = new RegExp(`##\\s*${heading}\\s*\\n([\\s\\S]*?)(?=##|$)`, 'i');
        const match = text.match(regex);
        return match ? match[1].trim() : '';
      };

      const idea = extractSection('Creative Concept & Vibe');
      const scenario = extractSection('8-Second Cinematic Scenario');
      const script = extractSection('Script & Voiceover');
      const audioProfile = extractSection('Audio & ASMR Profile');
      const imagePrompt = extractSection('Nano Banana 2 Image Prompt \\(Static\\)');
      const videoPrompt = extractSection('Veo 3.1 Video Prompt \\(Motion\\)');

      return res.json({
        dimension: "Narrative Concept",
        idea: idea || "Creative Concept",
        scenario: scenario || "",
        script: script || "",
        audioProfile: audioProfile || "",
        imagePrompt: imagePrompt || "",
        videoPrompt: videoPrompt || ""
      });
    } catch (error: any) {
      lastError = error;
      const errorStr = JSON.stringify(error);
      if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14')) {
        console.log("Key exhausted/rate limited in generate-post-content, trying next key...");
        continue;
      }
      throw error; // Throw immediately if it's not a rate limit error
    }
  }
  // If we exhausted all keys
  throw lastError;
} catch (error: any) {
  console.error("Error in generate-post-content:", error);
  res.status(500).json({ error: error.message });
}
});

  app.post("/api/generate-image", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { prompt, aspectRatio, referenceImageBase64 } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          const parts: any[] = [];
          if (referenceImageBase64) {
            parts.push({
              inlineData: {
                data: referenceImageBase64.split(',')[1],
                mimeType: referenceImageBase64.split(';')[0].split(':')[1] || 'image/jpeg'
              }
            });
          }
          
          const finalPrompt = prompt.includes('No text overlay') ? prompt : `${prompt} No text overlay.`;
          parts.push({ text: finalPrompt });

          const response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-image-preview',
            contents: { parts },
            config: {
              imageConfig: {
                aspectRatio: aspectRatio || "9:16",
                imageSize: "1K"
              }
            },
          });
          
          let foundImage = false;
          for (const part of response.candidates?.[0]?.content?.parts || []) {
            if (part.inlineData) {
              foundImage = true;
              return res.json({ url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` });
            }
          }
          if (!foundImage) throw new Error("No image data returned");
        } catch (error: any) {
          lastError = error;
          const errorStr = JSON.stringify(error);
          if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14')) {
            console.log("Key exhausted/rate limited in generate-image, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-image:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/generate-video", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { imageBytesBase64, prompt, aspectRatio } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          const mimeType = imageBytesBase64.split(';')[0].split(':')[1] || 'image/png';
          const imageBytes = imageBytesBase64.split(',')[1];
          
          let finalPrompt = prompt || 'Animate this image smoothly, keeping the product in focus.';
          if (!finalPrompt.includes('No text overlay')) finalPrompt += ' No text overlay.';
          if (!finalPrompt.includes('No sound')) finalPrompt += ' No sound.';
          
          let operation = await ai.models.generateVideos({
            model: 'veo-3.1-fast-generate-preview',
            prompt: finalPrompt,
            image: {
              imageBytes: imageBytes,
              mimeType: mimeType,
            },
            config: {
              numberOfVideos: 1,
              resolution: '720p',
              aspectRatio: aspectRatio || "9:16"
            }
          });

          while (!operation.done) {
            await new Promise(resolve => setTimeout(resolve, 10000));
            operation = await ai.operations.getVideosOperation({operation: operation});
          }

          if (operation.error) {
            throw new Error(JSON.stringify(operation.error));
          }

          const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
          if (!downloadLink) throw new Error("No video URI returned");
          
          return res.json({ url: downloadLink });
        } catch (error: any) {
          lastError = error;
          const errorStr = JSON.stringify(error);
          if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14')) {
            console.log("Key exhausted/rate limited in generate-video, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-video:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/generate-schedule", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { posts, platforms, startDate, endDate } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const today = new Date().toISOString();
          const prompt = `
            أنت خبير في جدولة المحتوى على منصات التواصل الاجتماعي (خاصة ${platforms.join(' و ')}).
            تاريخ اليوم هو: ${today}.
            الرجاء جدولة المنشورات في الفترة من ${startDate || today} إلى ${endDate || 'بعد أسبوعين'}.
            لدينا ${posts.length} منشورات جاهزة.
            قم باقتراح أفضل التواريخ والأوقات لنشر هذه المنشورات خلال هذه الفترة لتحقيق أعلى تفاعل.
            
            قم بإرجاع مصفوفة JSON تحتوي على كائن لكل منشور، حيث يحتوي الكائن على:
            - postId: المعرف الخاص بالمنشور (نفس المعرف الممرر).
            - scheduledDate: تاريخ ووقت النشر بصيغة ISO 8601 (مثال: 2026-04-15T15:00:00Z).
            
            بيانات المنشورات:
            ${JSON.stringify(posts.map((p: any) => ({ postId: p.id, platform: p.platform, idea: p.idea })))}
          `;

          const response = await ai.models.generateContent({
            model: "gemini-2.5-pro",
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    postId: { type: Type.STRING },
                    scheduledDate: { type: Type.STRING },
                  },
                  required: ["postId", "scheduledDate"]
                }
              }
            }
          });
          
          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          return res.json(JSON.parse(text));
        } catch (error: any) {
          lastError = error;
          const errorStr = JSON.stringify(error);
          if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14')) {
            console.log("Key exhausted/rate limited in generate-schedule, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-schedule:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/chat", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { message } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const prompt = `
            أنت مساعد ذكي لمنصة "Treehutshea" لأتمتة إنتاج الإعلانات.
            المستخدم يطلب إنشاء حملة إعلانية.
            قم بتحليل طلب المستخدم واستخراج الإعدادات التالية إن وجدت:
            - numPosts: عدد المنشورات (رقم)
            - platforms: المنصات المستهدفة (مصفوفة نصوص، مثلاً ["Instagram", "TikTok"])
            - aspectRatio: أبعاد الفيديو/الصورة (مثلاً "9:16", "1:1")
            - reviewPrompts: هل يريد مراجعة المطالبات قبل التوليد؟ (boolean)
            
            طلب المستخدم: "${message}"
            
            قم بإرجاع النتيجة بصيغة JSON فقط، بدون أي نص إضافي، تحتوي على الحقول التي تمكنت من استخراجها فقط.
          `;

          const response = await ai.models.generateContent({
            model: "gemini-2.5-pro",
            contents: prompt,
            config: {
              responseMimeType: "application/json"
            }
          });

          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          return res.json(JSON.parse(text));
        } catch (error: any) {
          lastError = error;
          const errorStr = JSON.stringify(error);
          if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14')) {
            console.log("Key exhausted/rate limited in chat, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in chat:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/proxy-video", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      const apiKey = apiKeys[0]; // Use the first available key for proxying
      const { url } = req.body;
      if (!url) {
        return res.status(400).json({ error: "URL is required" });
      }

      console.log("Proxying video URL:", url);

      let fetchUrl = url;
      const headers: Record<string, string> = {};

      if (fetchUrl.includes('generativelanguage.googleapis.com')) {
        const urlObj = new URL(fetchUrl);
        urlObj.searchParams.delete('key');
        if (!urlObj.searchParams.has('alt')) {
          urlObj.searchParams.set('alt', 'media');
        }
        fetchUrl = urlObj.toString();
        headers['x-goog-api-key'] = apiKey;
      } else {
        headers['x-goog-api-key'] = apiKey;
      }

      const response = await fetch(fetchUrl, { headers });

      if (!response.ok) {
        const text = await response.text();
        console.error(`Failed to fetch video: ${response.status} ${response.statusText}`, text);
        return res.status(response.status).json({ error: `Failed to fetch video: ${response.status} ${response.statusText} - ${text}` });
      }

      const contentType = response.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      res.send(buffer);
    } catch (error: any) {
      console.error("Error proxying video:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
