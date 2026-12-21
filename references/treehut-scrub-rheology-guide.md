# Tree Hut Scrub Rheology & Physical Behavior Guide

This reference document defines the authoritative physical, visual, and rheological behavior of **Tree Hut Shea Sugar Scrub** for AI video generation prompts on Gemini Omni Flash.

---

## 1. Visual & Light Interaction Physics

* **Glistening & Candied Finish:** Fully saturated with natural oils and moisture (such as shea butter and plant oils), the scrub mass features an extremely wet, glossy, highly reflective surface. Under studio or natural light, it catches thousands of tiny, sharp specular highlights, giving it a candied, jewel-like appearance.
* **Light Interaction & Opacity:** The scrub is semi-opaque with a dense, fleshy substance. It catches and diffuses light softly with soft internal volume diffusion, ensuring there is **zero flat paint look** or complete transparent gel look.
* **Inclusions:** Natural organic ingredient inclusions (e.g., coconut flakes, vanilla bean specs, fruit seed inclusions) are suspended throughout the dense matrix according to the product reference image.

---

## 2. Rheology & Mechanical Dynamics

* **Substance Rheology (Viscoelastic Bingham Plastic):** The scrub behaves physically as a viscoelastic Bingham plastic. At rest, it possesses high yield stress—allowing it to hold static peaks, sharp scoop contours, and a stiff shape inside the jar—alongside strong internal cohesion.
* **The "Goop-Pull" Interaction:** When a hand or fingers dip into the product to scoop, the scrub exhibits extreme tackiness and internal cohesion. Rather than crumbling like dry sand, flaking, running, or dripping like liquid, it stretches upward out of the jar in a thick, continuous, ribbon- or tongue-like mass that strongly fights gravity before snapping cleanly.
* **Grip & High Viscosity:** Because of its high density and extreme viscosity, fingers scooping the product sink deeply into the matrix, becoming fully embedded and partially invisible. The product heavily wraps around and clings to fingers, creating cohesive finger-to-bulk stretching bridges before snapping.
* **Application on Skin:** When massaged onto wet skin, the dense paste shears smoothly under hand friction. It resists instant liquid relaxation or melting, maintaining a glistening, protective physical exfoliation slurry paste layer across the skin.

---

## 3. Strict Negative Constraints (Enforced in Video Prompts)

To prevent AI video generation models from falling back on generic sugar scrub or lotion training data, every Scrub video prompt MUST enforce these strict negative constraints:

```text
Strict negative constraints: No dry sugar grains, no crumbling sand, no dry particle separation, no liquid dripping, no whipped, fluffy, yogurt, or lotion-like texture, no slime, jelly, or transparent gel behaviors, no flat or uniform surfaces.
```
