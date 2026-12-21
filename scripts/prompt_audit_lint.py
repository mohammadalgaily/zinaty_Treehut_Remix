#!/usr/bin/env python3
"""
Tree Hut Omni Flash Prompt Linter & Action Mechanics Auditor
Automates validation of prompt templates for Tree Hut cosmetics video ad production.
"""

import sys
import re
import csv

def audit_prompt(name, instruction, category="General"):
    issues = []

    # Check 1: Multimodal Slot Anchor
    if "Reference Image 1" not in instruction:
        issues.append("MISSING_SLOT_ANCHOR: 'Reference Image 1' not found. Uses generic 'the reference image' or 'start frame'.")

    # Check 2: Image Prompt Cleanliness (No visual texture/color descriptions in Image Prompt)
    if "2. Harmonized Video Prompt" in instruction or "3. Harmonized Video Prompt" in instruction or "Video Prompt" in instruction:
        parts = re.split(r"(?:[23]\.\s*Harmonized\s+)?Video\s+Prompt", instruction, flags=re.IGNORECASE)
        img_prompt = parts[0]
        if "glistening" in img_prompt.lower() or "candied finish" in img_prompt.lower() or "bingham plastic" in img_prompt.lower() or "viscoelastic" in img_prompt.lower():
            issues.append("IMAGE_PROMPT_POLLUTION: Texture or rheology description found inside Image Prompt. Remove to prevent double-conditioning glitches.")

    # Check 3: Gel Wash Cap Action
    if category.lower() in ["gel wash", "gelwash"] or "squeeze bottle" in instruction.lower():
        if "thumb flips open only the small hinged top cover" not in instruction:
            issues.append("GELWASH_CAP_MECHANICS: Missing explicit hinged top cover mechanics. Risk of detaching cap or pushing cap down.")
        if "spill over the open cap" in instruction.lower() or "pour over the open cap" in instruction.lower():
            issues.append("GELWASH_UPRIGHT_SPILL: Spilling over open cap while upright detected. Replace with 180° upside down tilt over wet palm.")

    # Check 4: Jar Lid Mechanics (only required if jar is opened during clip)
    if category.lower() in ["scrub", "whipped butter", "butter"] or "square jar" in instruction.lower() or "cylindrical jar" in instruction.lower():
        if ("un-twist" in instruction.lower() or "un-twisting" in instruction.lower() or "open top" in instruction.lower() or "unscrew" in instruction.lower() or "unscrewing" in instruction.lower()) and "jar already open" not in instruction.lower():
            if "one hand holds the jar steady" not in instruction and "holding the jar steady" not in instruction:
                issues.append("JAR_LID_MECHANICS: Missing two-handed jar support ('one hand holds jar steady'). Risk of floating/spinning jar glitch.")

    # Check 5: Shave Oil & Razor Grounding
    if category.lower() in ["shave oil", "shaveoil"] or "pump nozzle" in instruction.lower():
        if "razor" in instruction.lower():
            if "independently on the surface" not in instruction and "independently on the marble ledge" not in instruction and "independently on the shelf surface" not in instruction:
                issues.append("RAZOR_LEVITATION_RISK: Shaving razor mentioned without explicit independent surface grounding.")
            if "glides smoothly across the forearm" in instruction.lower() or "glides smoothly down the same forearm" in instruction.lower():
                issues.append("ACTIVE_SHAVING_ACTION: Active razor scraping detected. Replace with skin payoff (hair-free, radiant, hydrated) and resting razor macro.")

    # Check 6: Seamless Loop Hand Retraction
    if "smoothly retracts out of frame" not in instruction:
        issues.append("LOOP_RETRACTION_MISSING: Missing explicit hand retraction ('smoothly retracts out of frame') at t=10s.")

    # Check 7: Lineup / Collection Product Standardization
    if "collection of products" in instruction.lower() or "various products" in instruction.lower():
        issues.append("NON_IDENTICAL_LINEUP: Mentions 'collection/various products'. Change to 'lineup of identical units of exact same product container'.")

    # Check 8: Structured Audio Block
    if "Audio: SFX:" not in instruction:
        issues.append("UNSTRUCTURED_AUDIO: Audio field not formatted as 'Audio: SFX: ... | Speech: ... | Music: ...'.")

    return issues

def audit_file(filepath):
    print(f"Auditing file: {filepath}")
    with open(filepath, mode="r", encoding="utf-8-sig") as f:
        reader = list(csv.DictReader(f))

    total_templates = len(reader)
    clean_templates = 0

    for i, row in enumerate(reader):
        name = row.get("name", f"Row_{i+1}")
        category = row.get("category", "General")
        instruction = row.get("instruction", "")
        
        issues = audit_prompt(name, instruction, category)
        if not issues:
            clean_templates += 1
            print(f"  [PASS] {name} ({category})")
        else:
            print(f"  [FAIL] {name} ({category}):")
            for issue in issues:
                print(f"         - {issue}")

    print(f"\nAudit Complete: {clean_templates}/{total_templates} templates passed without issues.")

if __name__ == "__main__":
    if len(sys.argv) > 1:
        audit_file(sys.argv[1])
    else:
        print("Usage: python prompt_audit_lint.py <path_to_csv>")
