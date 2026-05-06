import express from "express";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import { fal } from "@fal-ai/client";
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

  app.post("/api/generate-seedance-prompts", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { productName, productDescription } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const productNameLower = productName.toLowerCase();
          const isButter = productNameLower.includes('butter');
          const isShaveOil = productNameLower.includes('shave oil') || productNameLower.includes('oil');
          const isGelWash = (productNameLower.includes('gel wash') || productNameLower.includes('gelwash') || productNameLower.includes('gel')) && !isShaveOil;
          const isScrub = !isGelWash && !isButter && !isShaveOil;
          
          const scrubTemplates = [
            `1. First, extract the core organic ingredients from the Product Description.
2. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"The [PRODUCT_NAME] in the reference image centered on a warm, minimalist stone or cream-toned surface, with fresh organic ingredients are styled around the jar: [EXTRACTED_INGREDIENTS]. Warm, diffused natural light illuminates the scene evenly."
Make sure you replace [PRODUCT_NAME] with the actual Product Name and [EXTRACTED_INGREDIENTS] with your extracted ingredients.

3. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A cosmetics commercial of a female right hand entering the scene, taking a scoop of the wet substance. The camera cuts to a close-up shot of her using the index and middle fingers to spread the mixture on the left inner forearm in a deliberate movement. The substance behave like a fruit jam, a semi-translucent, granular substance.The substance has the consistency of a thick, wet, a jam-like slurry wet mixture. It is spread in an uneven, somewhat oval patch midway between the wrist and the elbow. The index finger of the opposite hand (featuring a long, almond-shaped manicure) is actively pressing into and smearing the product."`,
            
            `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"Put the [PRODUCT_NAME] in the reference image on a minimalist bathroom setup, having wet or vaporized environment."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A female hand enters the frame and gently picks up an open jar. The camera shifts to reveal an upper shot of a Saudi woman in her 20s. It’s a headshot: she wears a simple, authentic Saudi headscarf and abaya).\\nShe lifts the open jar close to her nose and enjoys its scent. Her eyes are already half-closed, and a subtle, almost imperceptible smile forms—quietly expressing enjoyment and freshness.\\nThen she opens her eyes—not looking at the jar, but directly into the camera. The eye contact lasts for only half a second. No words. No exaggerated emotion. Just a calm, intriguing look, as if she’s holding a secret the viewer doesn’t yet understand—something they’re missing.\\nShe then pulls the jar slightly closer to herself, almost protectively. Her gaze drops back to it, and she closes her eyes again, returning to the moment.\\nThroughout the scene, her performance feels natural and refined, with Hollywood-level subtlety."`
          ];
          
          const butterTemplates = [
            `1. First, extract the core organic ingredients from the Product Description that reflect the product's scent.
2. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"The [PRODUCT_NAME] Whipped Shea Body Butter jar as shown in the reference image, centered on a warm, minimalist stone or cream-toned surface. The jar is open, lid placed beside it, revealing the whipped texture inside. Fresh organic ingredients that reflect the product's scent are styled loosely around it — [EXTRACTED_INGREDIENTS] — alongside a soft curl of raw shea butter. Warm, diffused natural light illuminates the scene evenly."
Make sure you replace [PRODUCT_NAME] with the actual Product Name and [EXTRACTED_INGREDIENTS] with your extracted ingredients.

3. The Video Prompt must be EXACTLY the following text, do not change a single word:
"[00:00-00:04] Camera: Macro close-up, slight dolly-in. Action: A female right hand featuring a long, almond-shaped French manicure enters the frame and scoops a generous portion of a dense, cosmetic substance from the open wide-mouth jar in the reference image using only her index finger. The product behaves like stiff whipped cream, exhibiting high cohesion and holding its shape perfectly on the fingertip. The substance has a completely matte, velvety, 100% opaque and non-reflective surface.
[00:04-00:08] Camera: Hard cut to an extreme macro close-up of a left inner forearm midway between the wrist and the elbow. Action: The index and middle fingers press firmly into the skin, spreading the whipped substance in a deliberate, smooth, downward stroke to create an oval patch. As the fingers smooth the product outward, the thick texture thins effortlessly.
Style: High-end cosmetics commercial ad, photorealistic, premium studio lighting with soft shadows, shallow depth of field.
(no subtitles)"`,

            `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"The [PRODUCT_NAME] Whipped Shea Body Butter jar as shown in the reference image, placed open in a minimalist bathroom setup with a wet or vaporized environment. The lid is beside the jar, the whipped texture is faintly visible inside."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A female hand enters the frame and gently picks up the open jar. The camera shifts to reveal an upper shot of a Saudi woman in her 20s. It's a headshot: she wears a simple, authentic Saudi headscarf and abaya. She lifts the open jar slightly close to her nose and enjoys its scent. Her eyes are already half-closed, and a subtle, almost imperceptible smile forms — quietly expressing enjoyment and freshness. Then she opens her eyes — not looking at the jar, but directly into the camera. The eye contact lasts for only half a second. No words. No exaggerated emotion. Just a calm, intriguing look, as if she's holding a secret the viewer doesn't yet understand — something they're missing. She then pulls the jar slightly closer to herself, almost protectively. Her gaze drops back to it, and she closes her eyes again, returning to the moment. Throughout the scene, her performance feels natural and refined, with Hollywood-level subtlety."`
          ];
          
          const shaveOilTemplate = `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of the [PRODUCT_NAME] Moisturizing Shave Oil placed on a bathroom counter or shower shelf. The bottle is upright with the pump visible, label clearly readable. Soft natural or warm indoor lighting, slightly imperfect composition. The exact product as in the reference image is casually positioned with the label and title visible. Subtle water droplets or moisture on the surface. Minimal, real-life background. Shot like a smartphone photo, natural shadows, no studio lighting, authentic everyday setting."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A realistic user-generated style skincare video filmed in a natural bathroom environment.
0:00 – 0:01 | Product Hook (1s)
Quick handheld shot of a Saudi female hand entering the scene and grabbing the shave oil bottle.
0:01 – 0:02.5 | Instant Dispense (1.5s)
Hard cut to action already in progress: The same hand holds the bottle tilted over a bare forearm lying horizontally in frame. A glossy, clear ribbon of gel flows vertically from the pump, entering the scene from the top and landing in a smooth, controlled stream onto the inner forearm skin. The gel is slightly viscous and fully transparent, catching the light as it settles on the skin surface. No bottle visible — only the flowing ribbon of gel entering frame from the top.
0:02.5 – 0:04 | Extreme Macro Texture (1.5s)
Hard cut to extreme close-up macro shot at very short distance. The gel is already resting on the forearm skin. Camera focuses tightly on the gel surface: its glass-clear transparency, subtle viscosity, and the way the ambient light refracts through it. The gel slowly begins to spread and thin at its edges under its own weight. Very shallow depth of field, strong background blur. Subtle natural forearm micro-movements to keep it organic. Smartphone macro lens feel, highly tactile and mesmerizing shot.
0:04 – 0:06.5 | Gel-to-Oil Transformation (2.5s)
Hard cut to close-up. The fingers of the opposite hand (almond-shaped manicure, visible only to mid-hand) are already working the gel slowly across the forearm. As the product is pressed and spread, it visibly transitions from a clear, slightly structured gel into a weightless, silky oil sheen — the forearm skin shifts from matte to a smooth, luminous, hydrated finish. The motion is slow and deliberate. No foam, no suds — only a frictionless, effortless glide that makes the transformation itself the visual payoff.
0:06.5 – 0:08 | Casual End Frame (1.5s)
Hard cut to the forearm, now carrying a clean, luminous oil sheen — skin visibly moisturized and gleaming. The same hand lifts the product bottle directly up toward the lens, label facing camera and remaining readable — a triumphant, authentic UGC-style presentation, giving the product a casual, playful slight shake gesture of approval."`;
          
          const gelWashTemplate = `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [foaming gel wash product] placed on a bathroom counter or shower shelf with the bottle is upright with a flip-top cap, label clearly visible and readable. Soft natural or warm indoor lighting, slightly imperfect composition. The exact product as in the image is casually positioned with the label and title visible. Subtle water droplets or moisture on the surface. Minimal, real-life background. Shot like a smartphone photo, natural shadows, no studio lighting, authentic everyday setting."
Make sure you replace [foaming gel wash product] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, do not change a single word:
"A realistic user-generated style skincare video filmed in a natural bathroom environment. 

0:00 – 0:01 | Product Hook (1s)
Quick handheld shot of a Saudi female's hand entering the scene and grabs the foaming gel wash.
0:01 – 0:02.5 | Instant Dispense (1.5s)
Hard cut to action already in progress:
The same hand holding a wet spherical nylon fine mesh bath pouf close to the camera. while a glossy thin ribbon of clear wash gel flows vertically entering the scene from the top (the gel is entering the frame pouring in a thin flow from the top suggesting the bottle is placed at the top but out of the frame, no bottle visible at all). The gel slightly stretches before settling precisely into the intricate, ruffled folds of the very wet pouf's mesh.

0:02.5 – 0:04 | Extreme Macro Texture (1.5s)
Hard cut to extreme close-up macro shot at very short distance.
The gel is already sitting on the highly wet pouf held by the same female hand.
Camera focuses tightly on the gel surface: glossy reflections, thickness, transparency.
The gel slowly spreads between the pouf fibers.
Very shallow depth of field, strong background blur.
Subtle natural hand micro-movements to keep it organic.
Smartphone macro lens feel, highly tactile and mesmerizing shot.

0:04 – 0:06.5 | Foam Expansion (2.5s)
Hard cut to close-up.
The pouf is already being pressed with same hand (only one hand is being used) and the foam is rapidly building and expanding outward through the mesh.
As pressure increases, dense, creamy foam pushes through the pouf holes in a soft, satisfying way.
Foam forms soft peaks and airy clusters.
Some foam slowly spills and drops naturally.
This ends with the hand still holding the exact same pouf with the foam, no pouf release happens.

0:06.5 – 0:08 | Casual End Frame (1.5s)
Hard cut to the same hand that is already slightly covered with foam while lifting the exact product directly up to the lens with the label faces camera briefly and remains readable, a shot of a triumphant, authentic UGC-style presentation, giving the product a casual, playful slight shake gesture of approval."`;

          let selectedTemplateInstruction = '';
          if (isGelWash) selectedTemplateInstruction = gelWashTemplate;
          else if (isButter) selectedTemplateInstruction = butterTemplates[Math.floor(Math.random() * butterTemplates.length)];
          else if (isShaveOil) selectedTemplateInstruction = shaveOilTemplate;
          else selectedTemplateInstruction = scrubTemplates[Math.floor(Math.random() * scrubTemplates.length)];

          const prompt = `You are the Seedance Director.
          
Product Name: ${productName}
Product Description: ${productDescription}

Your task is to prepare the image and video prompts using a strict template for Seedance 2.0.

${selectedTemplateInstruction}

Output as a strict JSON object with exactly these keys:
{
  "imagePrompt": "...",
  "videoPrompt": "..."
}`;

          const response = await ai.models.generateContent({
            model: "gemini-2.5-pro",
            contents: prompt,
            config: {
              temperature: 0.1, // Low temp for strictly following template
              responseMimeType: "application/json"
            }
          });
          
          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          
          const parsed = JSON.parse(text);

          return res.json({
            dimension: "Seedance 2.0 Template",
            idea: `Seedance 2.0 - Product Application (${productName})`,
            scenario: "Seedance 2.0 Template Scenario",
            script: "No voice", // No script needed for this flow
            imagePrompt: parsed.imagePrompt || "",
            videoPrompt: parsed.videoPrompt || ""
          });

        } catch (error: any) {
          lastError = error;
          const errorStr = JSON.stringify(error);
          if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14')) {
            console.log("Key exhausted/rate limited in generate-seedance-prompts, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-seedance-prompts:", error);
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

  app.post("/api/generate-video-fal", async (req, res) => {
    try {
      const { imageBytesBase64, prompt, aspectRatio } = req.body;
      const falKey = process.env.VITE_FAL_KEY || process.env.FAL_KEY;
      
      if (!falKey) {
        return res.status(400).json({ error: "FAL_KEY environment variable is missing. Please configure it in the Settings panel." });
      }

      let dataUrl = imageBytesBase64;
      if (!dataUrl.startsWith("data:")) {
        const mimeType = imageBytesBase64.split(';')[0].split(':')[1] || 'image/png';
        // if the string doesn't even have ';', it's just raw base64
        if (!imageBytesBase64.includes(';')) {
           dataUrl = `data:image/jpeg;base64,${imageBytesBase64}`;
        }
      }

      fal.config({
        credentials: falKey
      });

      console.log("Submitting to Fal AI Seedance 2.0...");
      const result = await fal.subscribe("bytedance/seedance-2.0/image-to-video", {
        input: {
          prompt: prompt || 'Animate this image smoothly.',
          image_url: dataUrl
        },
        logs: true,
        onQueueUpdate: (update) => {
          if (update.status === "IN_PROGRESS") {
            const logs = update.logs || [];
            if (logs.length > 0) {
               console.log("Fal AI In Progress:", logs[logs.length-1].message);
            }
          }
        },
      });

      if (!result.data || !result.data.video || !result.data.video.url) {
        throw new Error("Invalid response from Fal AI");
      }

      console.log("Fal AI completed successfully:", result.data.video.url);
      return res.json({ url: result.data.video.url });

    } catch (error: any) {
      console.error("Error in generate-video-fal:", error);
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
