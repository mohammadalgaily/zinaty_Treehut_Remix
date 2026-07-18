import dotenv from "dotenv";
dotenv.config({ override: true });

import express from "express";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import { fal } from "@fal-ai/client";
import path from "path";
import fs from "fs";
import { initializeApp, getApp, getApps } from "firebase/app";
import { getFirestore, collection, getDocs, addDoc, updateDoc, deleteDoc, doc, setDoc, getDoc } from "firebase/firestore";

// Read Firebase configuration dynamically from JSON to avoid ESM import attribute issues
const firebaseConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf8")
);

// Initialize Firebase App for server-side operations
const firebaseApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

function getApiKeys(req: express.Request): string[] {
  const keys: string[] = [];
  const userKey = req.headers['x-user-api-key'] as string;
  console.log("[getApiKeys] userKey from header:", userKey ? `Present (len: ${userKey.length})` : "Missing");
  if (userKey) {
    keys.push(...userKey.split(',').map(k => k.trim()).filter(k => k.length > 0));
  }

  const envKey = process.env.GEMINI_API_KEY;
  console.log("[getApiKeys] envKey from process.env:", envKey ? `Present (len: ${envKey.length})` : "Missing");
  if (envKey) {
    console.log("[getApiKeys] envKey starts with:", envKey.substring(0, 5), "is equal to placeholder?", envKey === 'MY_GEMINI_API_KEY');
  }
  if (envKey && envKey !== 'MY_GEMINI_API_KEY') {
    keys.push(...envKey.split(',').map(k => k.trim()).filter(k => k.length > 0));
  }
  
  console.log("[getApiKeys] Collected unique keys count:", new Set(keys).size);
  if (keys.length === 0) {
    throw new Error('GEMINI_API_KEY environment variable is missing or invalid. Please configure it in the Settings panel.');
  }
  
  return Array.from(new Set(keys)); // Unique keys
}

async function seedAgentConfig() {
  try {
    const skillsCol = collection(db, 'agentSkills');
    const skillsSnap = await getDocs(skillsCol);
    if (skillsSnap.empty) {
      console.log("Seeding initial agent skills in Firestore...");
      const initialSkills = [
        {
          id: 'skincare-ad-template-engine',
          name: 'Skincare Creative Template Engine',
          description: 'Design, engineer, or refactor high-conversion skincare Image and Video ad generation templates. Specialized in prompt structural consistency.',
          enabled: true,
          instructions: `---
name: skincare-ad-template-engine
description: Design, engineer, or refactor high-conversion skincare Image and Video ad generation templates. Supports both progressive scene-by-scene timing-controlled templates and continuous high-energy montages.
user-invocable: true
disable-model-invocation: false
argument-hint: "[optional: path/to/old_template.md or 'new concept idea']"
---

# Skincare Creative Template Engine & Refactoring Framework

This skill governs the end-to-end engineering, concept generation, and legacy refactoring of visual production prompts specifically optimized for image-to-image (I2I) and image-to-video (I2V) generation models. 

## 🤖 1. OPERATIONAL MODES & EXECUTION FLOW

You must systematically execute the following sequence for every query. Do not skip any steps, and do not rely on memory from previous runs—re-verify every parameter every time.

## 2. STRUCTURAL FREEDOM & TEMPLATE SCHEMAS

You are authorized and required to support TWO distinct structural schemas based on the user's specific request or the design goals of the template:

### Schema A: Scene-by-Scene Progressive Structure (UGC-Style)
This structure is divided into precise scene timing slots, summing to exactly 8 seconds.
- Every template of this schema MUST contain exactly:
  1. Image Prompt (Static frame at T=0): Defines environment, composition, lighting, product details with ZERO motion. Must contain brackets like [PRODUCT_NAME], [PRODUCT_COLOR].
  2. Video Prompt (Dynamic, timing-controlled): Defines 8-second UGC style progression, split by precise scene timings:
     - 0:00 – 0:02 | Product Hook (2s)
     - 0:02 – 0:04 | Instant Dispense (2s)
     - 0:04 – 0:06 | Extreme Macro Texture (2s)
     - 0:06 – 0:08 | Casual End Frame (2s)
     All dynamic elements like [PRODUCT_COLOR], [SCENT_COLOR_THEME] must be in brackets so the prompt generator can replace them programmatically.

### Schema B: Continuous High-Energy Montage Structure (Editorial/Cinematic Style)
This structure consists of a fluid, continuous paragraph with NO split timings. It describes a rapid sequence of cuts, camera movements, and seamless visual loops.
- Every template of this schema MUST contain exactly:
  1. Image Prompt (Static frame at T=0): Sets up the perfect initial composition, lighting, and product details with ZERO motion. Uses bracketed variables like [PRODUCT_NAME], [SCENT_VISUALS], [PRODUCT_COLOR].
  2. Video Prompt: Must be a single continuous paragraph with NO timing headers. It details rapid cuts, close-ups of product textures, action sequences (e.g., razor gliding, product dispensing), and a seamless transition back to the start frame to form a perfect visual loop.

## 3. FORMULAS & CATEGORIES:
The template category must map to:
- 'scrub': Granular, exfoliating, heavy texture.
- 'shaveOil': Transparent, highly viscous, sleek, razor sliding.
- 'butter': Whipped, thick, cream dollop, bedroom/cozy setting.
- 'gelWash': Clear, bubbly, flip-flop cap bottle, foaming lather.`,
          createdAt: new Date().toISOString()
        },
        {
          id: 'template-quality-auditor',
          name: 'Template Quality Auditor & WCAG Helper',
          description: 'Audits template syntax, verifies brackets completeness, ensures compliance with accessibility and high-contrast styling guides.',
          enabled: true,
          instructions: `Identify and fix issues in template instructions:
- Ensure brackets [PRODUCT_NAME], [PRODUCT_COLOR], [SCENT_COLOR_THEME] are balanced.
- Ensure the structural timings sum up exactly to 8 seconds.
- Avoid low-contrast descriptions or vague instructions.
- Ensure proper Arabic display labels when presenting template summaries to the user.`,
          createdAt: new Date().toISOString()
        }
      ];
      for (const skill of initialSkills) {
        await setDoc(doc(db, 'agentSkills', skill.id), skill);
      }
    }

    const toolsCol = collection(db, 'agentTools');
    const toolsSnap = await getDocs(toolsCol);
    if (toolsSnap.empty) {
      console.log("Seeding initial agent tools in Firestore...");
      const initialTools = [
        {
          id: 'list_templates',
          name: 'list_templates',
          description: 'Retrieve all templates currently stored in the system library, including their names, categories, and instructions.',
          enabled: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 'create_template',
          name: 'create_template',
          description: 'Add a brand new template to the database with a specific name, category, and instructions.',
          enabled: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 'update_template',
          name: 'update_template',
          description: 'Modify an existing template in the database by updating its name, category, or instructions text.',
          enabled: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 'delete_template',
          name: 'delete_template',
          description: 'Completely remove a template from the system library using its unique document ID.',
          enabled: true,
          createdAt: new Date().toISOString()
        }
      ];
      for (const t of initialTools) {
        await setDoc(doc(db, 'agentTools', t.id), t);
      }
    }
  } catch (err) {
    console.error("Error seeding agent configuration:", err);
  }
}

async function executeAgentTool(name: string, args: any): Promise<any> {
  const tplCol = collection(db, 'seedanceTemplates');
  
  if (name === "list_templates") {
    const snap = await getDocs(tplCol);
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    return { success: true, count: list.length, templates: list };
  }
  
  if (name === "create_template") {
    const docRef = await addDoc(tplCol, {
      name: args.name,
      category: args.category,
      instruction: args.instruction,
      group: args.group || 'universal',
      createdAt: new Date().toISOString()
    });
    return { success: true, id: docRef.id, message: `Successfully created template '${args.name}' with ID ${docRef.id}.` };
  }
  
  if (name === "update_template") {
    const docRef = doc(db, 'seedanceTemplates', args.id);
    const updateData: any = {};
    if (args.name !== undefined) updateData.name = args.name;
    if (args.category !== undefined) updateData.category = args.category;
    if (args.instruction !== undefined) updateData.instruction = args.instruction;
    if (args.group !== undefined) updateData.group = args.group;
    updateData.updatedAt = new Date().toISOString();
    
    await updateDoc(docRef, updateData);
    return { success: true, id: args.id, message: `Successfully updated template with ID ${args.id}.` };
  }
  
  if (name === "delete_template") {
    const docRef = doc(db, 'seedanceTemplates', args.id);
    await deleteDoc(docRef);
    return { success: true, id: args.id, message: `Successfully deleted template with ID ${args.id}.` };
  }
  
  throw new Error(`Unknown tool: ${name}`);
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Run the agent seeder
  await seedAgentConfig();

  app.use(express.json({ limit: '50mb' }));

  // AI Agent for templates
  app.post("/api/template-agent/chat", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      const apiKey = apiKeys[0];
      const { messages } = req.body;
      
      const ai = new GoogleGenAI({ apiKey });
      
      // 1. Fetch enabled skills to construct the system instructions
      const skillsCol = collection(db, 'agentSkills');
      const skillsSnap = await getDocs(skillsCol);
      let systemInstruction = `You are a specialized Template AI Agent for Seedance 2.0. Your role is to:
- Develop new templates upon user request (conversational style, in Arabic).
- Fix, refactor, or upgrade existing templates in the database.
- Read, write, delete, and list templates as requested (use your tools!).
- Maintain visual consistency, and ensure instructions strictly comply with our high-conversion structure:
  1. Image Prompt (static)
  2. Video Prompt (UGC structure: Hook, Dispense, Texture, End frame).

You are 100% capable of managing all templates individually or in bulk.
When requested to perform an operation (like listing, editing, or deleting), you MUST call the appropriate tool.
Once you execute a tool, describe the outcome clearly to the user in Arabic.

Enabled Skills Guidelines:\n`;

      skillsSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (data.enabled) {
          systemInstruction += `\n--- SKILL: ${data.name} ---\n${data.instructions}\n`;
        }
      });

      // 2. Fetch enabled tools
      const toolsCol = collection(db, 'agentTools');
      const toolsSnap = await getDocs(toolsCol);
      const enabledToolIds = new Set<string>();
      toolsSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (data.enabled) {
          enabledToolIds.add(data.id);
        }
      });

      // Map declarations
      const declarations: any[] = [];
      if (enabledToolIds.has('list_templates')) {
        declarations.push({
          name: "list_templates",
          description: "Get all templates currently stored in the library, including their Firestore IDs, names, categories, and instructions."
        });
      }
       if (enabledToolIds.has('create_template')) {
        declarations.push({
          name: "create_template",
          description: "Create a new template in the system. Use this to conversationaly develop and add new templates upon user request.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: "The name of the template in Arabic, e.g. 'حملة جديدة - زيت الاستحمام'" },
              category: { type: Type.STRING, description: "The category. Must be one of: 'scrub', 'shaveOil', 'butter', 'gelWash'." },
              instruction: { type: Type.STRING, description: "The complete instructions text containing: 1. Image Prompt (Static frame with brackets) and 2. Video Prompt (8-second progressive UGC scenes with brackets)." },
              group: { type: Type.STRING, description: "The template group/compatibility. Must be one of: 'universal' (all models), 'seedance' (for Seedance 2.0), or 'omni' (for Omni Flash)." }
            },
            required: ["name", "category", "instruction"]
          }
        });
      }
      if (enabledToolIds.has('update_template')) {
        declarations.push({
          name: "update_template",
          description: "Modify an existing template's name, category, or instructions. You must obtain the template's ID first.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: "The Firestore document ID of the template to edit." },
              name: { type: Type.STRING, description: "The updated template name." },
              category: { type: Type.STRING, description: "The updated category ('scrub', 'shaveOil', 'butter', 'gelWash')." },
              instruction: { type: Type.STRING, description: "The complete updated instructions text." },
              group: { type: Type.STRING, description: "The updated template group ('universal', 'seedance', 'omni')." }
            },
            required: ["id"]
          }
        });
      }
      if (enabledToolIds.has('delete_template')) {
        declarations.push({
          name: "delete_template",
          description: "Permanently delete a template from the library by its ID.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: "The Firestore ID of the template to delete." }
            },
            required: ["id"]
          }
        });
      }

      const toolsConfig = declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined;

      // 3. Run the Agent Loop
      let currentContents = [...messages];
      const agentLogs: string[] = [];
      let loopCount = 0;
      const maxLoops = 10;
      let finalResponseText = "";

      while (loopCount < maxLoops) {
        loopCount++;
        console.log(`[Agent] Run #${loopCount}...`);
        
        const response = await ai.models.generateContent({
          model: "gemini-3.5-flash",
          contents: currentContents,
          config: {
            systemInstruction,
            tools: toolsConfig
          }
        });

        const functionCalls = response.functionCalls;
        if (functionCalls && functionCalls.length > 0) {
          console.log("[Agent] requested function call(s):", functionCalls);
          
          const modelContent = response.candidates?.[0]?.content;
          currentContents.push(modelContent);

          const responseParts: any[] = [];
          
          for (const call of functionCalls) {
            const { name, args, id } = call;
            agentLogs.push(`استدعاء الأداة: ${name} بمدخلات: ${JSON.stringify(args)}`);
            
            let result;
            try {
              result = await executeAgentTool(name, args);
              agentLogs.push(`نجاح الأداة: تم تنفيذ العملية بنجاح.`);
            } catch (err: any) {
              console.error(`Error executing tool ${name}:`, err);
              result = { success: false, error: err.message };
              agentLogs.push(`فشل الأداة: ${err.message}`);
            }

            responseParts.push({
              functionResponse: {
                name,
                response: result,
                id
              }
            });
          }

          currentContents.push({
            role: "user",
            parts: responseParts
          });

        } else {
          finalResponseText = response.text || "";
          break;
        }
      }

      if (loopCount >= maxLoops && !finalResponseText) {
        finalResponseText = "عذراً، استغرق العميل وقتاً طويلاً في معالجة طلبك. يرجى محاولة طلب أبسط.";
      }

      return res.json({
        text: finalResponseText,
        logs: agentLogs
      });

    } catch (err: any) {
      console.error("Error in template-agent chat:", err);
      return res.status(500).json({ error: err.message });
    }
  });

  // API Routes
  app.post("/api/generate-post-content", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { productName, productCategory, productDescription, platforms, brandGuidelines, recentDimensions, additionalInstructions } = req.body;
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
Additional User Instructions: ${additionalInstructions || "None"}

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
        model: "gemini-3.5-flash",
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
          const { 
            productName, 
            productDescription, 
            customTemplates, 
            additionalInstructions,
            productCategory,
            excludeTemplates,
            videoModel
          } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          const productNameLower = productName.toLowerCase();
          const isButter = productNameLower.includes('butter') || productNameLower.includes('زبد');
          const isShaveOil = productNameLower.includes('shave') || productNameLower.includes('oil') || productNameLower.includes('حلاق');
          const isGelWash = (productNameLower.includes('gel') || productNameLower.includes('wash') || productNameLower.includes('استحمام')) && !isShaveOil;
          
          let category = productCategory;
          if (!category) {
            if (isGelWash) category = 'gelWash';
            else if (isButter) category = 'butter';
            else if (isShaveOil) category = 'shaveOil';
            else category = 'scrub';
          }
          
          let availableTemplates: { name: string, instruction: string, description?: string, isCustom?: boolean, group?: string }[] = [];
          
          // 1. Define all default templates (synced with SuperAdmin)
          const defaultTemplates = [
            {
              name: 'حملة روتين - سنفرة (تركيز الساعد)',
              category: 'scrub',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] bath products sitting on a shower shelf. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the tubs. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops gently cascade down the containers under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white and grey shower tiles in the background. A hand unscrews the lid of a wide, flat tub of **[PRODUCT_COLOR]** Scrub with a copper-rimmed lid, then uses a 4-finger scoop gesture to retrieve the product, catching clear reflections from the overhead shower lighting on its wet surface.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up downward pan along a wet forearm skin surface inside the shower. A hand smears a gritty, pale **[PRODUCT_COLOR]** scrub onto the wet forearm, spreading coarse exfoliation particles over the glistening skin under a bright overhead light that emphasizes the granular texture.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a sharp close-up tracking shot. A clean stream of water washes over the forearm, completely flushing away the scrub granules to reveal a polished, smooth, and revitalized bare skin surface under crisp directional shower lighting."`
            },
            {
              name: 'حملة روتين - زيت حلاقة (تركيز الساعد)',
              category: 'shaveOil',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] products sitting on a shower shelf next to a razor. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the bottles. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops cascade down the bottles under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white tiles and a chrome shower fixture. A hand holds a pump bottle of **[PRODUCT_COLOR]** Shave Oil and a coordinating brand razor simultaneously, using a pumping motion to prime the product under bright, direct shower lighting.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to an extreme close-up shot focusing on a wet forearm skin surface in the shower. A hand pumps clear, viscous **[PRODUCT_COLOR]** oil onto the wet skin; the oil slowly drips down the forearm under high-contrast lighting that highlights its refractive properties.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up tracking shot along the skin surface. A razor glides smoothly down the forearm, cleanly removing the oil layer and leaving a bare, wet, glistening path beneath bright overhead light catching the water droplets."`
            },
            {
              name: 'حملة روتين - زبدة الجسم (تركيز الساعد)',
              category: 'butter',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] products sitting on a bedroom vanity shelf. The background shows a cozy bedroom setting with a white bed and a dark red blanket. Soft, warm indoor lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a cozy bedroom environment.
0:00 – 0:02 | Product Hook (2s)
Medium shot of a warm bedroom setting with a white bed and a **[SCENT_COLOR_THEME]** blanket in the background. A beautifully curated vanity space displays a **[PRODUCT_COLOR]** container of Whipped Butter with its screw lid resting sitting next to an elegant decor piece under natural room lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a medium close-up shot in the dry indoor bedroom setting. The screw lid is twisted open, and a hand executes an index finger scoop to pick up a thick portion of cream. The container of **[PRODUCT_COLOR]** Whipped Butter is held directly towards the lens, showcasing the front label clearly under warm, natural room lighting.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up shot over a white bedsheet surface. A hand rubs the thick, opaque **[PRODUCT_COLOR]** cream into a dry forearm in long, smooth strokes, leaving rich trails that gradually blend completely into the skin under soft, warm indoor lighting.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a smooth, slow-motion beauty shot of the forearm held up to the light, fully moisturized with a subtle, healthy, non-greasy satin sheen, showcasing the deep skin hydration result under soft, flattering bedroom lighting."`
            },
            {
              name: 'حملة روتين - جل الاستحمام (تركيز الساعد)',
              category: 'gelWash',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] bath products sitting on a shower shelf. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the bottles. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops gently cascade down the bottles under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white shower wall tiles and a chrome showerhead in the background. Mirroring the movement shown in flip-flop cap open.jpg, a hand opens the cap and squeezes a clear plastic bottle to dispense bright, transparent **[PRODUCT_COLOR]** Gel Wash. The bottle features a copper cap and a coordinating brand label under bright overhead light.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up shot with a slight pan down. A hand vigorously rubs a thick, opaque white foam in swirling motions over a wet forearm skin surface. The expanding foam coats the forearm evenly under bright, even lighting highlighting the glossy wet skin and matte foam texture.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a slow-motion tracking shot down the forearm. Clean shower water rinses the foam away completely, leaving the bare forearm looking radiant, heavily hydrated, and beautifully beaded with water droplets against glistening wet shower tiles."`
            },
            {
              name: 'سيناريو شامل - زبدة الجسم (مظهر المسبح المتتالي)',
              category: 'butter',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] placed on the red brick coping of a swimming pool with rippling blue water behind. The jar is upright with its metallic bronze screw lid tightly closed, brand label clearly readable. Bright natural daylight with strong shadows, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in an outdoor pool environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of the red brick coping of a swimming pool with rippling blue water behind. A large **[PRODUCT_COLOR]** Whipped Butter jar with a metallic bronze screw lid rests statically in bright natural daylight with strong shadows.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a static medium shot on the red brick coping with a pool water background. The screw lid is turned open, and a hand uses an index finger to scoop out a dollop of thick cream. A smaller, identical **[PRODUCT_COLOR]** Whipped Butter jar abruptly pops into view beside the larger jar in bright natural daylight using a distinct pop-in transition.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a sequential pop-in transition shot on the red brick coping. Multiple product containers, including varied **[PRODUCT_COLOR]** Whipped Butter jars and matching layout items, pop into existence, stacking together cleanly in bright natural daylight.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Whipped Butter jar and a small Whipped Butter jar side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`
            },
            {
              name: 'سنفرة - ملمس العلبة والمكونات',
              category: 'scrub',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A realistic product shot of [PRODUCT_NAME] jar surrounded by its key ingredients: [EXTRACTED_INGREDIENTS]. Bright studio lighting and vibrant aesthetic."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Elegant surface with [EXTRACTED_INGREDIENTS] styled around.
- SUBJECT & DETAILED ACTION: Hands hold and present a clear jar of [PRODUCT_NAME] scrub.
- LIGHTING, CAMERA & TRANSITION: Soft lighting, static focus.

[0:02-0:05] Scene 2:
- ENVIRONMENT & BACKGROUND: Inside the open jar.
- SUBJECT & DETAILED ACTION: A finger scoops a thick chunk of the scrub, pulling it upward. High yield stress, viscoelastic stretching occurs before the clump separates.
- LIGHTING, CAMERA & TRANSITION: Close-up macro tracking.

[0:05-0:07] Scene 3:
- ENVIRONMENT & BACKGROUND: High-density textured background.
- SUBJECT & DETAILED ACTION: Extreme macro shot of the [PRODUCT_NAME] scrub texture churning, showing micro-sparkles and dense crystalline aggregate.
- LIGHTING, CAMERA & TRANSITION: Macro cinematography, very shallow depth of field.

[0:07-0:10] Scene 4:
- ENVIRONMENT & BACKGROUND: Cozy space.
- SUBJECT & DETAILED ACTION: Fingers manipulate the scooped scrub, holding it above the jar, showing that the scooped chunk retains its structural integrity."`
            },
            {
              name: 'جل استحمام - تدفق ورغوة',
              category: 'gelWash',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A beautiful high-contrast product shot of [PRODUCT_NAME] Gel Wash bottle placed upright, on a wet shelf, with subtle bubbles around the base."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Wet, glossy shelf setting with running water drops in background.
- SUBJECT & DETAILED ACTION: The [PRODUCT_NAME] bottle stands upright as thick, glossy [GEL_COLOR] gel pours onto its cap, pooling and cascading down the sides.
- LIGHTING, CAMERA & TRANSITION: Even overhead indoor lighting.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Cozy bathroom sink or shower area.
- SUBJECT & DETAILED ACTION: A hand squeezes the [PRODUCT_NAME] bottle, dispensing gel onto a wet palm, then rubs the palms together to create a rich, dense white lather.
- LIGHTING, CAMERA & TRANSITION: Warm studio-like lighting. High-angle static shot.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Close-up focusing on wet skin surface.
- SUBJECT & DETAILED ACTION: The lathered hands smooth the dense foam across a wet forearm in long, satisfying strokes.
- LIGHTING, CAMERA & TRANSITION: Bright, flattering lighting emphasizing the creamy, thick texture of the foam."`
            },
            {
              name: 'زيت حلاقة - طقوس الدش والساعد',
              category: 'shaveOil',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A clean commercial image of [PRODUCT_NAME] Shave Oil bottle standing next to a sleek razor on a wet marble bathroom ledge."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Shaded corner of a luxurious bathtub or shower.
- SUBJECT & DETAILED ACTION: A hand lifts the [PRODUCT_NAME] bottle, showing water droplets clinging to the wet glass.
- LIGHTING, CAMERA & TRANSITION: Diffused wet-look lighting. Close-up.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Shower with running water drops on tiles.
- SUBJECT & DETAILED ACTION: The hand pumps a generous splash of clear, viscous [PRODUCT_NAME] oil directly onto a wet forearm.
- LIGHTING, CAMERA & TRANSITION: Bright backlight highlighting the refractive oil ribbon.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Highly wet skin focus.
- SUBJECT & DETAILED ACTION: A sleek razor is drawn smoothly down the forearm, parting the water and oil mixture to leave a perfectly clear, smooth, hydrated path.
- LIGHTING, CAMERA & TRANSITION: Slow-motion close-up tracking shot."`
            },
            {
              name: 'زبدة الجسم - اللمسة والترطيب',
              category: 'butter',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A highly stylized flat-lay of [PRODUCT_NAME] Body Butter jar open, with the cream visible, styled next to raw shea butter blocks and soft linen fabrics."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Soft-toned warm bedroom dresser or shelf.
- SUBJECT & DETAILED ACTION: A hand opens the jar of [PRODUCT_NAME] body butter, showing a thick, luxurious cream texture.
- LIGHTING, CAMERA & TRANSITION: Gentle side natural light. Static shot.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Cozy bedroom background with warm tones.
- SUBJECT & DETAILED ACTION: Fingers touch the creamy surface, scooping up a dollop of [PRODUCT_NAME] butter that holds its stiff whipped shape on the fingertip.
- LIGHTING, CAMERA & TRANSITION: Macro close-up.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Smooth, dry skin surface.
- SUBJECT & DETAILED ACTION: The scooped cream is spread onto a dry forearm in long, circular motions, leaving a rich, deeply hydrated glow.
- LIGHTING, CAMERA & TRANSITION: Bright, warm, flattering lighting showing the skin's healthy luster."`
            }
          ];

          const targetGroup = videoModel === 'seedance-2.0' ? 'seedance' : 'omni';

          // 2. Merge Custom Templates (if any) with Default Templates (avoid duplicates by name)
          if (customTemplates && customTemplates.length > 0) {
            customTemplates.forEach((t: any) => {
              const templateGroup = t.group || 'universal';
              const isMatch = templateGroup === 'universal' || templateGroup === targetGroup;

              if (isMatch && (t.category === category || t.category === 'general')) {
                availableTemplates.push({
                  name: t.name || t.title || 'Custom Template',
                  instruction: t.instruction,
                  description: t.description || 'Custom template created in admin panel',
                  isCustom: true,
                  group: templateGroup
                });
              }
            });
          }

          // Add default templates of this category if not already added/customized under the same name
          defaultTemplates.forEach((def: any) => {
            const templateGroup = def.group || 'universal';
            const isMatch = templateGroup === 'universal' || templateGroup === targetGroup;

            if (isMatch && def.category === category) {
              const alreadyHasCustom = availableTemplates.some(t => t.name === def.name);
              if (!alreadyHasCustom) {
                availableTemplates.push({
                  name: def.name,
                  instruction: def.instruction,
                  description: 'Default template',
                  isCustom: false,
                  group: templateGroup
                });
              }
            }
          });

          // Final safeguard fallback: if availableTemplates is still somehow empty, add all matching defaults
          if (availableTemplates.length === 0) {
            defaultTemplates.forEach((def: any) => {
              const templateGroup = def.group || 'universal';
              const isMatch = templateGroup === 'universal' || templateGroup === targetGroup;
              if (isMatch) {
                availableTemplates.push({
                  name: def.name,
                  instruction: def.instruction,
                  description: 'Default template',
                  group: templateGroup
                });
              }
            });
          }

          // Absolute fallback if everything is empty: load all default templates of this category
          if (availableTemplates.length === 0) {
            defaultTemplates.forEach((def: any) => {
              if (def.category === category) {
                availableTemplates.push({
                  name: def.name,
                  instruction: def.instruction,
                  description: 'Default template',
                  group: def.group || 'universal'
                });
              }
            });
          }

          const cleanName = (name: string) => name.replace(/['"“”]/g, '').trim().toLowerCase();

          // Physically filter out the excluded templates from availableTemplates for the LLM prompt
          let templatesForLLM = [...availableTemplates];
          if (excludeTemplates && excludeTemplates.length > 0) {
            const unused = availableTemplates.filter(t => {
              const tNameClean = cleanName(t.name);
              return !excludeTemplates.some((ex: string) => cleanName(ex) === tNameClean);
            });
            if (unused.length > 0) {
              templatesForLLM = unused;
            }
          }

          console.log(`[Seedance Director] Category: ${category}. Total available: ${availableTemplates.length}. Excluded: ${JSON.stringify(excludeTemplates)}. Sent to LLM: ${templatesForLLM.length}`);

          const templatesSummary = templatesForLLM.map((t, idx) => `ID: ${idx}, Name: "${t.name}"
--- INSTRUCTION START ---
${t.instruction}
--- INSTRUCTION END ---`).join('\n\n');

          const excludePrompt = (excludeTemplates && excludeTemplates.length > 0)
            ? `\nCRITICAL CONSTRAINT: You MUST NOT select any of the following already-used templates if other options exist: [${excludeTemplates.join(', ')}]. Please select a different available template to maintain maximum post variety. Only reuse an excluded template if no other valid template remains for the product's category.`
            : '';

          const isOmni = videoModel === 'gemini-omni-flash-preview';
          let modelSpecificTask = '';
          if (isOmni) {
            modelSpecificTask = `
CRITICAL DIRECTIVE FOR OMNI FLASH (Continuous High-Energy Montage):
- You MUST construct the "videoPrompt" as a SINGLE CONTINUOUS paragraph with NO scene timestamp headers (do NOT use "[00:00-00:02]" or similar timing marks).
- It must describe a fluid, rapid sequence of continuous camera cuts and seamless product loops, fully detailed to match the selected template's structure.
- Follow the custom 'skincare-ad-template-engine' instructions exactly (Schema B style).`;
          } else {
            modelSpecificTask = `
CRITICAL DIRECTIVE FOR SEEDANCE 2.0 (Progressive Timing-Controlled UGC):
- You MUST divide the "videoPrompt" into precise scene timing slots, summing up to exactly 8 seconds.
- Every timing slot MUST follow the exact Schema A UGC-style structure:
  0:00 – 0:02 | Product Hook (2s)
  0:02 – 0:04 | Instant Dispense (2s)
  0:04 – 0:06 | Extreme Macro Texture (2s)
  0:06 – 0:08 | Casual End Frame (2s)
- Ensure all timestamps are perfectly structured.`;
          }

          const prompt = `You are the Seedance Director.
          
Product Name: ${productName}
Product Description: ${productDescription}
User Additional Instructions: ${additionalInstructions || "None"}
Product Category: ${category}
Target Video Model: ${videoModel || 'seedance-2.0'}

Available Templates:
${templatesSummary}
${excludePrompt}

YOUR TASK:
1. Analyze the Product and the User's Additional Instructions.
2. Select the template from "Available Templates" that BEST matches the instructions and category. (Note: Avoid choosing any templates listed in the Excluded list if possible).
3. Generate the "imagePrompt" by taking the selected template's Image Prompt instruction and replacing [BRACKETED] placeholders with product details. You must follow the exact format of the template's Image Prompt instruction.
4. Generate the "videoPrompt" by taking the selected template's Video Prompt text/instructions, replacing [BRACKETED] placeholders (such as [PRODUCT_NAME], [PRODUCT_COLOR], [GEL_COLOR], [SCENT_COLOR_THEME], [PRODUCT_CONTAINER], etc.) with appropriate descriptive values derived from the product details.
${modelSpecificTask}

Output as a strict JSON object with exactly these keys:
{
  "selectedTemplateName": "...",
  "imagePrompt": "...",
  "videoPrompt": "..."
}`;

          // Fetch dynamic skills associated with this model from Firestore
          let dynamicSkillsInstructions = "";
          try {
            const skillsRef = collection(db, 'agentSkills');
            const skillsSnap = await getDocs(skillsRef);
            const activeSkills = skillsSnap.docs
              .map(d => ({ id: d.id, ...d.data() }) as any)
              .filter(s => s.enabled !== false && (s.associatedModel === 'universal' || s.associatedModel === videoModel || !s.associatedModel));
            
            if (activeSkills.length > 0) {
              dynamicSkillsInstructions = activeSkills.map((s: any) => `[Skill: ${s.name}]\n${s.instructions}`).join('\n\n');
            }
          } catch (err) {
            console.error("Error fetching dynamic agent skills:", err);
          }

          const systemInstructionText = `You are the Seedance Director. You are an expert AI agent equipped with deep domain skills in product prompt generation.
          
${dynamicSkillsInstructions || "Follow instructions carefully to generate highly accurate skincare product prompts."}`;

          const response = await ai.models.generateContent({
            model: "gemini-3.5-flash",
            contents: { parts: [{ text: prompt }] },
            config: {
              temperature: 0.2,
              responseMimeType: "application/json",
              systemInstruction: systemInstructionText
            }
          });
          
          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          
          const parsed = JSON.parse(text);
          const cleanSelectedName = parsed.selectedTemplateName ? cleanName(parsed.selectedTemplateName) : '';
          const foundTemplate = availableTemplates.find(t => cleanName(t.name) === cleanSelectedName) || availableTemplates[0];
          console.log(`[Seedance Director] Selected template: "${foundTemplate.name}"`);
          const selectedTemplate = foundTemplate.instruction;
          
          // Double-layer robust extraction: 
          // 1. First, check if LLM returned the completed video prompt directly
          let videoPrompt = parsed.videoPrompt || "";
          
          // 2. If missing or LLM failed, fallback to regex programmatic extraction
          if (!videoPrompt) {
            const videoPromptMatch = selectedTemplate.match(/3\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n"([\s\S]*?)"/i) 
                                 || selectedTemplate.match(/2\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n"([\s\S]*?)"/i)
                                 || selectedTemplate.match(/3\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n([\s\S]*)/i)
                                 || selectedTemplate.match(/2\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n([\s\S]*)/i);
            
            if (videoPromptMatch) {
              videoPrompt = videoPromptMatch[1].trim();
              if (videoPrompt.startsWith('"') && videoPrompt.endsWith('"')) {
                videoPrompt = videoPrompt.slice(1, -1);
              }
            } else {
              // Third layer fallback: take the whole instruction after the first prompt block
              const splitPart = selectedTemplate.split(/2\./i)[1] || selectedTemplate;
              videoPrompt = splitPart.trim();
            }
          }

          // Handle the weird escaping in the template text if any (like \n in bathScrub2)
          if (videoPrompt) {
            videoPrompt = videoPrompt.replace(/\\n/g, '\n');

            // Simple heuristic to extract a color/theme from product description for high-fidelity replacements
            const descLower = (productDescription + " " + productName).toLowerCase();
            let productColor = 'vibrant';
            let gelColor = 'clear';
            let capColor = 'bronze';
            let backdropColor = 'pastel';
            let tileColor = 'grey';
            let scentTheme = 'sweet';
            let container = 'bottle';

            if (descLower.includes('watermelon') || descLower.includes('بطيخ') || descLower.includes('red') || descLower.includes('احمر')) {
              productColor = 'pink-red';
              gelColor = 'pink';
              scentTheme = 'watermelon';
            } else if (descLower.includes('coconut') || descLower.includes('جوز الهند') || descLower.includes('white') || descLower.includes('ابيض')) {
              productColor = 'creamy white';
              gelColor = 'clear white';
              scentTheme = 'coconut';
            } else if (descLower.includes('vanilla') || descLower.includes('فانيليا') || descLower.includes('gold') || descLower.includes('ذهبي') || descLower.includes('amber')) {
              productColor = 'warm golden';
              gelColor = 'golden amber';
              scentTheme = 'vanilla';
            } else if (descLower.includes('vitamin c') || descLower.includes('ليمون') || descLower.includes('orange') || descLower.includes('برتقال')) {
              productColor = 'bright orange';
              gelColor = 'orange-tinted';
              scentTheme = 'citrus';
            } else if (descLower.includes('lavender') || descLower.includes('خزامى') || descLower.includes('purple') || descLower.includes('بنفسج')) {
              productColor = 'soft purple';
              gelColor = 'lavender-tinted';
              scentTheme = 'lavender';
            } else if (descLower.includes('peach') || descLower.includes('خوخ')) {
              productColor = 'warm peach';
              gelColor = 'peach-tinted';
              scentTheme = 'peach';
            } else if (descLower.includes('rose') || descLower.includes('ورد')) {
              productColor = 'soft rose pink';
              gelColor = 'pink-tinted';
              scentTheme = 'rose';
            } else if (descLower.includes('blue') || descLower.includes('ازرق')) {
              productColor = 'ocean blue';
              gelColor = 'blue-tinted';
              scentTheme = 'ocean';
            }

            // Perform programmatic replacements for bracketed placeholders (back-up in case LLM missed any)
            videoPrompt = videoPrompt
              .replace(/\[PRODUCT_NAME\]/gi, productName)
              .replace(/\*\*\[PRODUCT_NAME\]\*\*/gi, productName)
              .replace(/\[PRODUCT_COLOR\]/gi, productColor)
              .replace(/\*\*\[PRODUCT_COLOR\]\*\*/gi, productColor)
              .replace(/\[GEL_COLOR\]/gi, gelColor)
              .replace(/\*\*\[GEL_COLOR\]\*\*/gi, gelColor)
              .replace(/\[CAP_COLOR\]/gi, capColor)
              .replace(/\*\*\[CAP_COLOR\]\*\*/gi, capColor)
              .replace(/\[BACKDROP_COLOR\]/gi, backdropColor)
              .replace(/\*\*\[BACKDROP_COLOR\]\*\*/gi, backdropColor)
              .replace(/\[TILE_COLOR\]/gi, tileColor)
              .replace(/\*\*\[TILE_COLOR\]\*\*/gi, tileColor)
              .replace(/\[BACKGROUND_COLOR\]/gi, 'warm cream')
              .replace(/\*\*\[BACKGROUND_COLOR\]\*\*/gi, 'warm cream')
              .replace(/\[SECONDARY_BACKDROP_COLOR\]/gi, 'pastel')
              .replace(/\*\*\[SECONDARY_BACKDROP_COLOR\]\*\*/gi, 'pastel')
              .replace(/\[SCENT_COLOR_THEME\]/gi, scentTheme)
              .replace(/\*\*\[SCENT_COLOR_THEME\]\*\*/gi, scentTheme)
              .replace(/\[PRODUCT_CONTAINER\]/gi, container)
              .replace(/\*\*\[PRODUCT_CONTAINER\]\*\*/gi, container);
          }

          return res.json({
            dimension: `Seedance Template: ${parsed.selectedTemplateName}`,
            idea: `Seedance 2.0 - Product Application (${productName})`,
            scenario: "Seedance 2.0 Template Scenario",
            script: "No voice",
            imagePrompt: parsed.imagePrompt || "",
            videoPrompt: videoPrompt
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
          const { prompt, aspectRatio, referenceImageBase64, model } = req.body;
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
            model: model || 'gemini-3.1-flash-image-preview',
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

  const activeOperations = new Map<string, any>();

  app.post("/api/generate-video", async (req, res) => {
    try {
      const apiKeys = getApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { imageBytesBase64, prompt, aspectRatio, model } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          const mimeType = imageBytesBase64.split(';')[0].split(':')[1] || 'image/png';
          const imageBytes = imageBytesBase64.split(',')[1];
          
          let finalPrompt = prompt || 'Animate this image smoothly, keeping the product in focus.';
          if (!finalPrompt.includes('No text overlay')) finalPrompt += ' No text overlay.';
          if (!finalPrompt.includes('No sound')) finalPrompt += ' No sound.';
          
          const modelToUse = model || 'gemini-omni-flash-preview';

          if (modelToUse === 'gemini-omni-flash-preview') {
            console.log("Using Gemini Omni Flash for video generation...");
            const interaction = await ai.interactions.create({
              model: 'gemini-omni-flash-preview',
              input: [
                {
                  type: 'image',
                  mime_type: mimeType,
                  data: imageBytes
                },
                {
                  type: 'text',
                  text: finalPrompt
                }
              ],
              background: true,
              store: true,
              stream: false,
              response_format: {
                type: 'video',
                aspect_ratio: aspectRatio || '9:16'
              }
            });

            if (!interaction || !interaction.id) {
              throw new Error("Failed to start Gemini Omni Flash interaction");
            }

            // Save details to in-memory map
            activeOperations.set(interaction.id, { 
              type: 'omni', 
              id: interaction.id, 
              apiKey 
            });
            console.log("Successfully started Omni Flash interaction and stored:", interaction.id);

            return res.json({ operationName: interaction.id });
          } else {
            let operation = await ai.models.generateVideos({
              model: modelToUse,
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

            if (!operation || !operation.name) {
              throw new Error("Failed to start video generation operation");
            }

            // Save the full operation object to our in-memory map
            activeOperations.set(operation.name, operation);
            console.log("Successfully started video operation and stored in map:", operation.name);

            return res.json({ operationName: operation.name });
          }
        } catch (error: any) {
          lastError = error;
          const errorStr = JSON.stringify(error);
          if (errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('quota') || errorStr.includes('code":14') || errorStr.includes('503') || errorStr.includes('UNAVAILABLE')) {
            console.log("Key exhausted, rate limited, or service unavailable in generate-video, trying next key or retrying...");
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

  app.post("/api/generate-video-status", async (req, res) => {
    try {
      const { operationName } = req.body;
      if (!operationName) {
        return res.status(400).json({ error: "Missing operationName" });
      }

      let operation = activeOperations.get(operationName);
      if (!operation) {
        return res.json({ done: true, error: "لم يتم العثور على عملية التوليد أو انتهت صلاحيتها. يرجى المحاولة مرة أخرى." });
      }

      console.log("Polling video operation status from map for name:", operationName);

      if (operation && operation.type === 'omni') {
        const omniAi = new GoogleGenAI({ apiKey: operation.apiKey });
        const interaction = await omniAi.interactions.get(operation.id);
        
        console.log(`Polling Omni Flash interaction status for ${operation.id}: ${interaction.status}`);
        
        if (interaction.status === "completed") {
          activeOperations.delete(operationName);

          const videoPart = interaction.output_video;
          if (!videoPart || (!videoPart.data && !videoPart.uri)) {
            return res.json({ done: true, error: "لم يتم إرجاع أي فيديو من نموذج Omni Flash." });
          }

          const fs = await import('fs');
          const path = await import('path');
          const tmpDir = path.join(process.cwd(), 'tmp_videos');
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
          }
          const filePath = path.join(tmpDir, `video-${operation.id}.mp4`);
          
          let videoBuffer: Buffer;
          if (videoPart.data) {
            videoBuffer = Buffer.from(videoPart.data, 'base64');
          } else if (videoPart.uri) {
            const uriResponse = await fetch(videoPart.uri);
            if (!uriResponse.ok) {
              throw new Error(`Failed to fetch video from URI: ${videoPart.uri}`);
            }
            videoBuffer = Buffer.from(await uriResponse.arrayBuffer());
          } else {
            throw new Error("No video data or URI available");
          }

          fs.writeFileSync(filePath, videoBuffer);
          console.log(`Saved Omni Flash video to local path: ${filePath}`);

          return res.json({ done: true, url: `/api/video-data/${operation.id}` });
        } else if (["failed", "cancelled"].includes(interaction.status)) {
          activeOperations.delete(operationName);
          return res.json({ done: true, error: `فشل توليد الفيديو من نموذج Omni Flash: حالة العملية هي ${interaction.status}` });
        }

        return res.json({ done: false });
      }

      // Legacy Veo processing
      const apiKeys = getApiKeys(req);
      const apiKey = apiKeys[0];
      const ai = new GoogleGenAI({ apiKey });

      operation = await ai.operations.getVideosOperation({ operation });
      
      // Update in-memory map with the fresh operation state
      activeOperations.set(operationName, operation);

      if (operation.done) {
        // Clean up map once complete
        activeOperations.delete(operationName);

        if (operation.error) {
          console.error("Operation finished with error:", operation.error);
          return res.json({ done: true, error: JSON.stringify(operation.error) });
        }

        const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
        if (!downloadLink) {
          return res.json({ done: true, error: "No video URI was returned in completed operation" });
        }

        // Save standard Veo video locally to preserve it permanently
        try {
          const fs = await import('fs');
          const path = await import('path');
          const tmpDir = path.join(process.cwd(), 'tmp_videos');
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
          }

          const cleanId = operationName.replace(/[^a-zA-Z0-9_\-]/g, '-');
          const filePath = path.join(tmpDir, `video-${cleanId}.mp4`);

          console.log(`Downloading standard Veo video from Google API to local path: ${filePath}`);
          
          let urlObj = new URL(downloadLink);
          if (!urlObj.searchParams.has('alt')) {
            urlObj.searchParams.set('alt', 'media');
          }
          urlObj.searchParams.set('key', apiKey);

          const responseVideo = await fetch(urlObj.toString(), { redirect: 'follow' });
          if (!responseVideo.ok) {
            throw new Error(`Failed to download video from Google API: ${responseVideo.status} ${responseVideo.statusText}`);
          }

          const videoBuffer = Buffer.from(await responseVideo.arrayBuffer());
          fs.writeFileSync(filePath, videoBuffer);
          console.log(`Saved Veo video to local path: ${filePath}`);

          return res.json({ done: true, url: `/api/video-data/${cleanId}` });
        } catch (downloadErr: any) {
          console.error("Error downloading standard Veo video locally:", downloadErr);
          // Fallback to direct link if download failed
          return res.json({ done: true, url: downloadLink });
        }
      }

      return res.json({ done: false });
    } catch (error: any) {
      console.error("Error checking video status:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/generate-video-fal", async (req, res) => {
    try {
      const { imageBytesBase64, prompt, aspectRatio } = req.body;
      const userFalKey = req.headers['x-user-fal-key'] as string;
      const falKey = (userFalKey && userFalKey.trim().length > 0)
        ? userFalKey.trim()
        : (process.env.VITE_FAL_KEY || process.env.FAL_KEY);
      
      if (!falKey) {
        return res.status(400).json({ error: "FAL_KEY API key is missing. Please configure it in the Settings panel." });
      }

      let dataUrl = imageBytesBase64;
      if (!dataUrl?.startsWith("data:")) {
        if (imageBytesBase64 && !imageBytesBase64.includes(';')) {
           dataUrl = `data:image/jpeg;base64,${imageBytesBase64}`;
        }
      }

      if (!dataUrl) {
        return res.status(400).json({ error: "imageBytesBase64 is required" });
      }

      fal.config({
        credentials: falKey
      });

      console.log("Submitting to Fal AI Seedance 2.0 (image-to-video)...");
      try {
        const result = await fal.subscribe("bytedance/seedance-2.0/image-to-video", {
          input: {
            prompt: prompt || 'Animate this image smoothly.',
            image_url: dataUrl,
            resolution: "720p",
            duration: "8"
            // aspect_ratio might not be supported directly by this model, 
            // usually it inherits image aspect ratio. Removing to avoid 400/403 if invalid.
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
          console.error("Fal AI Response missing video data:", JSON.stringify(result));
          throw new Error("Invalid response from Fal AI: " + JSON.stringify(result));
        }

        console.log("Fal AI completed successfully:", result.data.video.url);
        
        // Save Fal video locally to preserve it permanently
        try {
          const fs = await import('fs');
          const path = await import('path');
          const tmpDir = path.join(process.cwd(), 'tmp_videos');
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
          }

          // Generate a unique ID for the Fal video file to keep it organized and unique
          const uniqueId = `fal-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
          const filePath = path.join(tmpDir, `video-${uniqueId}.mp4`);

          console.log(`Downloading Fal video from ${result.data.video.url} to local path: ${filePath}`);
          const responseVideo = await fetch(result.data.video.url);
          if (!responseVideo.ok) {
            throw new Error(`Failed to download video from Fal CDN: ${responseVideo.status} ${responseVideo.statusText}`);
          }

          const videoBuffer = Buffer.from(await responseVideo.arrayBuffer());
          fs.writeFileSync(filePath, videoBuffer);
          console.log(`Saved Fal video to local path: ${filePath}`);

          return res.json({ url: `/api/video-data/${uniqueId}` });
        } catch (downloadErr: any) {
          console.error("Error downloading Fal video locally:", downloadErr);
          // Fallback to direct link if download failed
          return res.json({ url: result.data.video.url });
        }
      } catch (falError: any) {
        console.error("Fal AI SDK Error:", falError);
        // If it's a 403, it's likely the key or quota
        const status = falError.status || (falError.message?.includes('403') ? 403 : 500);
        return res.status(status).json({ 
          error: falError.message || "Error from Fal AI Service",
          details: falError.body || falError.data || null
        });
      }

    } catch (error: any) {
      console.error("Error in generate-video-fal route:", error);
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
            model: "gemini-3.5-flash",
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
            model: "gemini-3.5-flash",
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
      const { url } = req.body;
      if (!url) {
        return res.status(400).json({ error: "URL is required" });
      }

      console.log("Proxying video URL:", url);

      const fetchWithKey = async (targetUrl: string, key: string) => {
        let urlObj: URL;
        try {
          urlObj = new URL(targetUrl);
        } catch (e) {
          console.log("Relative URL passed to proxy-video, reconstructing with localhost:", targetUrl);
          urlObj = new URL(targetUrl, `http://localhost:${PORT}`);
        }
        
        // If it is a direct Google Storage pre-signed URL, fetch it directly with no modifications
        if (urlObj.hostname.includes('storage.googleapis.com')) {
          console.log("Fetching Google Storage URL directly without key:", targetUrl);
          return await fetch(targetUrl);
        }

        // If it's not a googleapis.com URL, fetch it directly without any key or custom headers
        if (!urlObj.hostname.includes('googleapis.com')) {
          console.log("Fetching non-google URL directly via proxy:", targetUrl);
          return await fetch(targetUrl);
        }

        // For generativelanguage or other Google APIs, ensure alt=media is present for file downloads
        if (!urlObj.searchParams.has('alt')) {
          urlObj.searchParams.set('alt', 'media');
        }
        
        // Set the API key as a query parameter.
        urlObj.searchParams.set('key', key);
        
        console.log("Proxying Google API video request with query key parameter.");
        
        // Fetch following redirects automatically
        return await fetch(urlObj.toString(), {
          redirect: 'follow'
        });
      };

      let response = await fetchWithKey(url, apiKeys[0]);

      // If failed and we have more keys, try them
      if (!response.ok && apiKeys.length > 1) {
        console.log(`Proxy first attempt failed (${response.status}), trying remaining ${apiKeys.length - 1} keys...`);
        for (let i = 1; i < apiKeys.length; i++) {
          try {
            const retryResponse = await fetchWithKey(url, apiKeys[i]);
            if (retryResponse.ok) {
              console.log(`Proxy success with key at index ${i}`);
              response = retryResponse;
              break;
            } else {
              console.warn(`Proxy attempt ${i} failed: ${retryResponse.status}`);
            }
          } catch (err) {
            console.error(`Proxy attempt ${i} error:`, err);
          }
        }
      }

      if (!response.ok) {
        const text = await response.text();
        console.error(`Failed to fetch video after trying all keys: ${response.status} ${response.statusText}`, text);
        return res.status(response.status).json({ error: `Failed to fetch video: ${response.status} ${response.statusText}`, details: text });
      }

      const contentType = response.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      
      const arrayBuffer = await response.arrayBuffer();
      return res.send(Buffer.from(arrayBuffer));

    } catch (error: any) {
      console.error("Error in proxy-video:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/video-data/:id", async (req, res) => {
    try {
      const fs = await import('fs');
      const path = await import('path');
      const filePath = path.join(process.cwd(), 'tmp_videos', `video-${req.params.id}.mp4`);
      
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: "لم يتم العثور على ملف الفيديو المطلوب." });
      }
      
      res.setHeader('Content-Type', 'video/mp4');
      return res.sendFile(filePath);
    } catch (error: any) {
      console.error("Error serving video:", error);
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

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
  server.timeout = 600000; // 10 minutes
}

startServer();
