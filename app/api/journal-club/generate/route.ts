import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { readFile, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { createClient } from '@/lib/supabase/server';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, BorderStyle, Table, TableRow, TableCell, WidthType, VerticalAlign } from 'docx';
import { generateRequestId, logGeneration, logStep, categorizeError } from '@/lib/generation-logger';
import { sendDownloadEmailResend, sendPptStatusNotificationResend } from '@/lib/sendEmailResend';

// Shared DOI regex pattern
export const DOI_REGEX = /^10\.\d{4,}/;

// Lazy init to avoid build-time errors
let groq: Groq | null = null;
function getGroq() {
  if (!groq) {
    groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  }
  return groq;
}


// Extract text from PDF using pdf-parse
// Supports both local file paths and Supabase Storage URLs
async function extractPdfText(input: string): Promise<string> {
  let pdfBuffer: Buffer;

  // Check if input is a URL (Supabase Storage)
  if (input.startsWith('http://') || input.startsWith('https://')) {
    console.log(`[PDF] Downloading from URL: ${input}`);
    const response = await fetch(input);
    if (!response.ok) {
      throw new Error(`Failed to download PDF: ${response.status}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    pdfBuffer = Buffer.from(arrayBuffer);
    console.log(`[PDF] Downloaded ${pdfBuffer.length} bytes`);
  } else {
    // Local file path - allow both uploads dir and /tmp
    const uploadsDir = path.join(process.cwd(), 'uploads');
    const tmpDir = '/tmp';
    const resolvedPath = path.resolve(input);

    // Allow files from uploads dir or /tmp (used on Render)
    const isValidPath = resolvedPath.startsWith(path.resolve(uploadsDir)) ||
                        resolvedPath.startsWith(tmpDir);
    if (!isValidPath) {
      throw new Error('Invalid file path');
    }

    if (!existsSync(input)) {
      throw new Error('PDF file not found');
    }

    pdfBuffer = await readFile(input);
  }

  // Dynamic import to avoid build-time issues
  const pdf = (await import('pdf-parse')).default;
  const data = await pdf(pdfBuffer);

  const fullText = data.text;
  console.log(`[PDF] Extracted ${fullText.length} chars from ${data.numpages} pages`);
  return fullText;
}

async function cleanupFile(filePath: string): Promise<void> {
  // Skip cleanup for URLs (Supabase Storage files are cleaned up separately)
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) {
    console.log(`[Cleanup] Skipping URL cleanup: ${filePath}`);
    return;
  }

  try {
    if (existsSync(filePath)) {
      await unlink(filePath);
      console.log(`[Cleanup] Deleted: ${filePath}`);
    }
  } catch (error) {
    console.error(`[Cleanup] Failed to delete ${filePath}:`, error);
  }
}

function sanitizeContent(text: string, maxLength: number = 30000): string {
  return text
    .substring(0, maxLength)
    .replace(/```/g, '~~~')
    .replace(/\*\*\s*(system|assistant|user)\s*:/gi, '$1:')
    .trim();
}

async function fetchPaperAbstract(doi: string): Promise<{ title: string; abstract: string; authors: string[] }> {
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (!res.ok) throw new Error('CrossRef lookup failed');

  const data = await res.json();
  const work = data.message;

  return {
    title: work.title?.[0] || 'Unknown Title',
    abstract: work.abstract || 'No abstract available',
    authors: work.author?.map((a: { given?: string; family?: string }) => `${a.given || ''} ${a.family || ''}`).slice(0, 5) || [],
  };
}

// ============================================================================
// COMPREHENSIVE CRITICAL APPRAISAL GENERATOR (17 Parallel Sections)
// Based on Journal_Club_V2 architecture for maximum depth and teaching quality
// ============================================================================

interface GeneratedAppraisal {
  clinicalQuestion: string;
  bottomLine: string;
  executiveSummary: string;
  paperBasics: string;
  studyDesign: string;
  historicalContext: string;
  criticalAppraisalChecklist: string;
  methodsDeepDive: string;
  researchGlossary: string;
  resultsInterpretation: string;
  criticalAnalysis: string;
  criticisms: string;
  impactAndEvidence: string;
  defenseQuestions: string;
  funding: string;
  fullMarkdown: string;
}

// Generate CRITICAL APPRAISAL content using parallel section generation
async function generateCriticalAppraisal(paper: { title: string; content: string; authors: string[]; isFullText: boolean }): Promise<string> {
  console.log('[Critical Appraisal] Starting comprehensive 17-section parallel generation...');
  const startTime = Date.now();

  // Run ALL sections in parallel for maximum speed
  const [
    clinicalQuestion,
    bottomLine,
    executiveSummary,
    paperBasics,
    studyDesign,
    historicalContext,
    criticalAppraisalChecklist,
    methodsDeepDive,
    resultsInterpretation,
    criticalAnalysis,
    criticisms,
    impactAndEvidence,
    defenseQuestions,
    funding,
  ] = await Promise.all([
    generateClinicalQuestion(paper),
    generateBottomLine(paper),
    generateExecutiveSummary(paper),
    generatePaperBasics(paper),
    generateStudyDesign(paper),
    generateHistoricalContext(paper),
    generateCriticalAppraisalChecklist(paper),
    generateMethodsDeepDive(paper),
    generateResultsInterpretation(paper),
    generateCriticalAnalysis(paper),
    generateCriticisms(paper),
    generateImpactAndEvidence(paper),
    generateDefenseQuestions(paper),
    generateFunding(paper),
  ]);

  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`[Critical Appraisal] ✅ All 14 sections completed in ${duration}s (parallel execution!)`);

  // Get static research glossary
  const researchGlossary = getResearchMethodologyGlossary();

  // Combine all sections into structured markdown
  const fullMarkdown = `## Paper Basics

${paperBasics}

## Executive Summary

### Clinical Question (PICO)
${clinicalQuestion}

### Key Takeaway
${bottomLine}

### Overview
${executiveSummary}

## Study Design

${studyDesign}

## Historical Context

${historicalContext}

## Methods Deep-Dive (Teaching Explanations)

${methodsDeepDive}

## Results Interpretation

${resultsInterpretation}

## Critical Appraisal Checklist

${criticalAppraisalChecklist}

## Critical Analysis

${criticalAnalysis}

## Criticisms & Limitations

${criticisms}

## Impact & Current Evidence

${impactAndEvidence}

## Funding & Conflicts of Interest

${funding}

## Research Methodology Glossary

${researchGlossary}

---
*Generated with DNB Portal - Journal Club Critical Appraisal Tool*
`;

  return fullMarkdown;
}

// Individual section generators
async function generateClinicalQuestion(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Analyze this research paper and create a single, focused clinical question in PICO format.

${paper.content.substring(0, 3000)}

Format as a single clear question like:
"In [population], does [intervention] compared to [comparator] result in [outcome]?"

Keep it concise and clinically focused.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.3,
    max_tokens: 1800,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateBottomLine(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Provide a concise "Bottom Line" summary of this study in exactly 2-3 sentences.

${paper.content.substring(0, 4000)}

Include:
1. What was found (key result)
2. Clinical significance (why it matters)

Be direct and actionable. This should give clinicians the essential takeaway.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.5,
    max_tokens: 900,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateExecutiveSummary(paper: { title: string; content: string }): Promise<string> {
  const prompt = `You are a medical educator. Create executive summary as MARKDOWN TABLE ONLY.

Paper content (first 4000 chars):
${paper.content.substring(0, 4000)}

Format as markdown table:

| Section | Content |
|---------|---------|
| What the study was about | [1-2 sentence summary in simple English] |
| Main findings | [Key results in conversational tone - explain jargon immediately] |
| Key takeaway (why it matters) | [Clinical implications and importance] |

CRITICAL: Output ONLY the markdown table. NO paragraphs.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.7,
    max_tokens: 3000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generatePaperBasics(paper: { title: string; content: string; authors: string[] }): Promise<string> {
  const prompt = `Analyze this research paper and extract basic information.

${paper.content.substring(0, 3000)}

Provide in this format:

**Title:** [Full title]
**Authors:** ${paper.authors.join(', ') || '[First author et al.]'}
**Journal:** [Journal name, Year]
**Study Type:** [RCT/Cohort/Meta-analysis/etc.]

### PICO Framework
- **Population:** [Who was studied]
- **Intervention:** [What was tested]
- **Comparator:** [What was it compared to]
- **Outcome:** [What was measured]`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.3,
    max_tokens: 2400,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateStudyDesign(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Extract the study design details in a clean bulleted format.

${paper.content.substring(0, 3000)}

Provide:
- **Study Type:** [RCT, Cohort, etc.]
- **Sample Size:** [N total, groups if applicable]
- **Setting:** [Where conducted]
- **Enrollment:** [Start-end dates]
- **Follow-up:** [Duration]
- **Analysis:** [ITT, Per-protocol, etc.]
- **Primary Outcome:** [What was measured]

Only include bullets for information actually present in the paper.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.3,
    max_tokens: 1800,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateHistoricalContext(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Analyze this research paper's historical background and context.

${paper.content.substring(0, 5000)}

Provide analysis covering ONLY the background and context:

### Treatment/Procedure Evolution Timeline

**IMPORTANT:** If this paper discusses a treatment, procedure, drug, or intervention, create a detailed chronological table showing its evolution UP TO the time of this study:

| Year/Period | Milestone/Development | Significance/Impact |
|-------------|----------------------|---------------------|
| YYYY | [First description, early attempts, pilot studies] | [Why it mattered] |
| YYYY | [Key trials, FDA approvals, guideline changes] | [Clinical impact] |
| [Study Year] | [This study's place in timeline] | [What gap it aimed to fill] |

Include 4-6 rows. If NOT about a treatment/procedure, write "N/A - This study does not involve a treatment timeline."

### Why This Study Was Conducted

| Aspect | Context Leading Up to the Study |
|--------|----------------------------------|
| Unmet Clinical Problem | What problem existed? |
| Scientific Gap | What was unknown or uncertain? |
| Prevailing Belief/Practice | What was standard practice before this? |
| Specific Aims | What did the researchers aim to answer? |

Focus ONLY on context leading up to the study. Do NOT discuss results or impact.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.6,
    max_tokens: 6000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateCriticalAppraisalChecklist(paper: { title: string; content: string }): Promise<string> {
  const prompt = `You are a medical research methodologist. Perform a 3-tier critical appraisal of this study.

${paper.content.substring(0, 6000)}

### Tier 1: CASP Quick Appraisal

First, identify the study type (RCT, Cohort, Cross-sectional, Case-control, Systematic Review) and use the appropriate CASP checklist.

Create a markdown table:

| Question | Answer | Evidence | Why It Matters |
|----------|--------|----------|----------------|
| Did the study address a clearly focused issue? | ✅ YES / ❌ NO / ⚠️ CANT TELL | [Evidence from paper] | [Explanation] |
| Was the cohort/group recruited acceptably? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Was exposure/intervention accurately measured? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Was outcome accurately measured? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Have confounding factors been identified? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Was follow-up complete and long enough? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Are results precise (CI reported)? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Are results applicable to local population? | ✅/❌/⚠️ | [Evidence] | [Why important] |

**Overall CASP Score:** X/8 (XX%)
**Interpretation:** [High/Moderate/Low quality]

---

### Tier 2: Risk of Bias (For RCTs only)

If this is an RCT, assess using Cochrane RoB 2 domains:
- Randomization process
- Deviations from intended interventions
- Missing outcome data
- Measurement of outcome
- Selection of reported result

If NOT an RCT, write: "**Note:** RoB 2 is for RCTs only. This study is [study type], so Tier 2 is not applicable."

---

### Tier 3: EQUATOR Guideline Compliance

Based on study type, assess compliance with CONSORT (RCT), STROBE (observational), or PRISMA (systematic review).

| Item # | Requirement | Status | Evidence |
|--------|------------|--------|----------|
| 1 | Title indicates study design | YES/NO/PARTIAL | [Evidence] |
| 2 | Structured abstract | YES/NO/PARTIAL | [Evidence] |
| ... | [Continue with 10-15 key items] | ... | ... |

**Compliance Score:** X/Y items (XX%)`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.5,
    max_tokens: 8000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateMethodsDeepDive(paper: { title: string; content: string }): Promise<string> {
  const prompt = `You are a 140 IQ professor teaching 90 IQ medical students. TEACH methodology and biostatistics using MARKDOWN TABLES. Explain concepts with analogies.

${paper.content.substring(0, 5000)}

## Study Design

| Aspect | Explanation |
|--------|-------------|
| Type | [Cohort/RCT/etc] |
| What This Means | [Teach like explaining to confused student - WHY this design?] |
| Goal | [What question were they trying to answer] |
| Analogy | [Real-world comparison that makes it click] |

## Population & Sample

| Aspect | Details |
|--------|---------|
| Source | [Where participants came from] |
| Inclusion | [Who was eligible] |
| Final N | [How many people] |
| Follow-up | [How long] |

## Sample Size Concepts (Teaching Table)

| Concept | Plain English Explanation with Analogy |
|---------|----------------------------------------|
| Alpha α | [Explain false alarm rate with analogy] |
| Beta β | [Explain missed opportunity rate with analogy] |
| Power | [Explain ability to detect real effect] |
| Effect Size | [How BIG a difference matters clinically] |

## Statistical Analysis (TEACH not just list)

| Test Method | What It Does (Plain English) | Why Used Here | Results & Interpretation |
|-------------|------------------------------|---------------|--------------------------|
| [Method 1] | [Explain with analogy] | [Why makes sense] | [HR/OR = X means...] |
| [Method 2] | [Explain] | [Why] | [Results] |

## Confounders

| Aspect | Explanation |
|--------|-------------|
| What Are Confounders | [Hidden influencers that could mess up results] |
| What They Adjusted For | [List variables] |
| Why This Matters | [Isolating effect of exposure] |`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.7,
    max_tokens: 8000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateResultsInterpretation(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Analyze ALL statistical results using MARKDOWN TABLES for clear presentation.

${paper.content}

### Primary Outcomes

| Outcome | Intervention Group | Control Group | Effect Size | 95% CI | P-value | Clinical Interpretation |
|---------|-------------------|---------------|-------------|--------|---------|------------------------|
| [Name] | X% (n/N) | Y% (n/N) | RR/HR/OR: Z | A to B | p=C | [Plain language interpretation] |

### Secondary Outcomes

| Outcome | Result | Statistical Significance | Interpretation |
|---------|--------|-------------------------|----------------|
| [Name] | X vs Y | p=Z, 95% CI [A, B] | [Explanation] |

### Key Statistical Measures

| Measure | Value | Clinical Meaning |
|---------|-------|------------------|
| Hazard Ratio (HR) | X.XX (95% CI: A-B) | [Plain language - what does this mean for patients?] |
| Number Needed to Treat (NNT) | XX | [Treat X patients to help 1] |
| Absolute Risk Reduction | X% | [Real-world impact] |

Include all numerical values, confidence intervals, and p-values from the paper.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.5,
    max_tokens: 8000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateCriticalAnalysis(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Critically analyze this study's strengths and weaknesses.

${paper.content}

### Strengths (What They Did Well)
- [3-5 specific strengths with brief explanations]

### Weaknesses (Limitations & Biases)
- [3-5 limitations, explain impact on validity]

### Clinical Implications
- How does this change clinical practice?
- Who should/shouldn't apply these findings?
- What questions remain unanswered?

Be balanced. Acknowledge both merits and flaws.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.6,
    max_tokens: 4000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateCriticisms(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Identify 4-6 key criticisms or limitations of this study.

${paper.content}

Provide as a simple bulleted list. Each criticism should be:
- One clear limitation or methodological concern
- Brief (1-2 sentences)
- Clinically relevant

Focus on the most important issues that affect interpretation and generalizability.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.5,
    max_tokens: 2400,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateImpactAndEvidence(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Analyze the real-world impact of this research and current evidence.

${paper.content.substring(0, 5000)}

### Trial Performance & Outcomes
- Did the trial succeed or fail in meeting its objectives?
- Were there any unexpected findings?
- How strong was the evidence generated?

### Impact on Science & Clinical Practice
- How did this change medical practice or guidelines?
- What level of evidence does it represent (landmark vs incremental)?
- Which guidelines or recommendations changed because of this?

### Current Evidence (What We Know Now, 2025)
- Has this been replicated or contradicted by later studies?
- What do current guidelines say about this topic?
- What's the current state-of-the-art?

Be factual and balanced.`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.6,
    max_tokens: 6000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateDefenseQuestions(paper: { title: string; content: string }): Promise<string> {
  const prompt = `You are a critical 140 IQ professor grilling 90 IQ medical students at journal club about this paper:

${paper.content.substring(0, 6000)}

Generate EXACTLY 48 questions (16 simple + 16 moderate + 16 tough) with answers in this EXACT format:

## 🟢 Simple Intensity (16 questions)

**Q1.** What was the main objective of the study?
**A1.** [2-3 sentence answer from the paper]

**Q2.** What type of study design was employed?
**A2.** [2-3 sentence answer]

**Q3.** Who were the study participants?
**A3.** [2-3 sentence answer]

[Continue Q4-Q16...]

---

## 🟡 Moderate Intensity (16 questions)

**Q17.** How might selection bias have affected the results?
**A17.** [3-4 sentence answer with critical reasoning]

**Q18.** What are the key limitations of this study's methodology?
**A18.** [3-4 sentence answer]

[Continue Q19-Q32...]

---

## 🔴 Tough Intensity (16 questions)

**Q33.** If you were designing this study today, what would you change and why?
**A33.** [4-5 sentence detailed answer with specific improvements]

**Q34.** How do these findings compare to conflicting evidence in the literature?
**A34.** [4-5 sentence answer]

[Continue Q35-Q48...]

IMPORTANT:
- Generate ALL 48 questions with numbered Q&A format
- Simple: Basic factual recall
- Moderate: Critical thinking and methodology
- Tough: Advanced analysis, redesign, literature comparison`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.7,
    max_tokens: 16000,
  });

  return response.choices[0]?.message?.content || '';
}

async function generateFunding(paper: { title: string; content: string }): Promise<string> {
  const prompt = `Extract funding information from this paper.

${paper.content.substring(0, 8000)}

Provide a brief statement about:
- Who funded the study
- Any conflicts of interest mentioned
- Role of funders in study design/analysis

If no funding information is found, return "Not specified in the paper."`;

  const response = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    temperature: 0.3,
    max_tokens: 900,
  });

  return response.choices[0]?.message?.content || '';
}

// Static Research Methodology Glossary
function getResearchMethodologyGlossary(): string {
  return `
| Term | Simple Explanation | Example | Why It Matters |
|------|-------------------|---------|----------------|
| **P-value** | Chance results happened by random luck. Lower = less likely to be luck. | p=0.02 means 2% chance of fluke | p<0.05 = less than 5% chance results are accidents |
| **Alpha (α)** | Threshold for "significant" (usually 0.05). Risk of false positive. | Setting rule BEFORE study | If moved after seeing results = cheating |
| **Sample Size (N)** | Number of people studied. Bigger = more reliable. | Polling 10 vs 10,000 voters | Small N = results might be flukes |
| **Confidence Interval (CI)** | Range where TRUE effect probably lives. 95% CI = 95% sure answer is in this range. | Height 170cm (95% CI: 165-175) | Narrow CI = precise. Wide CI = uncertain |
| **NNT** | Patients to treat to help ONE extra person. Lower = better. | NNT=5 means treat 5, help 1 extra | NNT=2 amazing, NNT=100 weak |
| **NNH** | Patients to treat to HARM one. Higher = safer. | NNH=100 means treat 100, harm 1 | Compare NNT vs NNH for risk-benefit |
| **Hazard Ratio (HR)** | Compares SPEED of events over time. | HR=0.6 means 40% slower bad events | HR=1.0 no difference, HR<1 protective |
| **Relative Risk (RR)** | Compares PROBABILITY of events. | RR=2 means twice the probability | RR can overstate if baseline risk tiny |
| **Odds Ratio (OR)** | Like RR but uses ODDS. Used in case-control studies. | OR≈RR when outcome is rare (<10%) | OR exaggerates when outcome common |
| **Absolute Risk Reduction (ARR)** | Simple DIFFERENCE in rates. More clinically meaningful. | 10% placebo, 5% drug = ARR 5% | Shows REAL-WORLD impact |
| **Intention-to-Treat (ITT)** | Analyze by ASSIGNED group, even if they switched. Conservative. | 100 randomized, 20 quit, analyze all 100 | Gold standard. Mirrors real compliance |
| **Per-Protocol** | Analyze only those who FOLLOWED protocol. Can overestimate. | Only analyze 80 who took meds perfectly | Less realistic than ITT |
| **Type I Error** | False positive - concluding effect when none exists (crying wolf). | Finding "lost" keys in pocket | p<0.05 means 5% risk |
| **Type II Error** | False negative - missing real effect. | Keys in drawer but didn't check | Underpowered studies have high risk |
| **Selection Bias** | Study participants differ from target population. | Surveying gym-goers about exercise | Check inclusion/exclusion criteria |
| **Confounding** | Third variable creates fake association. | Ice cream & drowning (confounder: hot weather) | Randomization prevents. Look for adjusted analyses |

**Note:** Simplified for journal club. Consult biostatistician for rigorous work.
`;
}

// Generate RECENT ADVANCES content from topic using R-A-P-I-D Framework
async function generateRecentAdvancesFromTopic(topic: string, subject: string): Promise<{ title: string; content: string }> {
  const prompt = `You are an expert medical educator creating a "Recent Advances" seminar presentation using the R-A-P-I-D Framework.

**Topic:** ${topic}
**Subject/Specialty:** ${subject}

Generate comprehensive content using the R-A-P-I-D Framework:

## R — RATIONALE (Why This Advance Matters)
- What gap existed previously in management/diagnosis?
- What patient-important outcomes were unsatisfactory?
- What is the burden of disease that required new solutions?
- What major trial(s) or discoveries changed practice?

## A — ADVANCEMENT (What Exactly Is New)
Cover all relevant new developments:
- New drugs (mechanism, dosing, advantages)
- New devices or technologies
- Updated diagnostic cut-offs or criteria
- New biomarkers
- Novel imaging techniques
- Revised clinical criteria
- New procedural techniques
- AI/ML applications
- Telemedicine advances

## P — PROOF (Evidence: Trials + Guidelines)
Present the evidence base:
- Landmark trials with year, results, effect size, NNT if applicable
- Recent guideline updates (society name, year, key recommendations)
- Meta-analyses and systematic reviews
- Real-world registry data
- Strength of recommendation (Grade A/B/C)

## I — IMPLEMENTATION (Indian/Hospital Context)
Practical applicability:
- Cost considerations in Indian healthcare
- Availability of drugs/devices in India
- Skill level and training required
- Infrastructure changes needed
- Workflow modifications
- Limitations in resource-limited settings
- Step-by-step implementation guide

## D — DIRECTION (Future Research & Developments)
What's coming next:
- Agents in pipeline (Phase 2/3 trials)
- Ongoing trials to watch
- AI and digital health tools
- Preventive strategies
- Translational research
- Policy-level changes expected
- Personalized/precision medicine approaches

## PESTLE SNAPSHOT (Brief)
One line each:
- **P**olitical: Policy implications
- **E**conomic: Cost impact
- **S**ocial: Patient/public health impact
- **T**echnological: Tech requirements
- **L**egal: Regulatory/medicolegal
- **E**thical: Key ethical considerations

## TAKE-HOME SUMMARY
- 5-7 key points clinicians should remember
- Before vs After practice change comparison

Format as clean markdown suitable for Gamma presentation slides. Be comprehensive, evidence-based, and clinically relevant.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 8000,
    temperature: 0.3,
  });

  const content = completion.choices[0]?.message?.content || 'Generation failed';
  return { title: topic, content };
}

// Generate RECENT ADVANCES content from PDF using R-A-P-I-D Framework
async function generateRecentAdvancesFromPdf(paper: { title: string; content: string }): Promise<string> {
  const prompt = `You are an expert medical educator. Based on this review article/recent advances document, create a comprehensive seminar presentation using the R-A-P-I-D Framework.

**Document Title:** ${paper.title}

**Content:** ${paper.content}

Generate detailed presentation content using the R-A-P-I-D Framework:

## R — RATIONALE (Why This Advance Matters)
Based on the document, explain:
- What gap existed previously?
- What patient outcomes were unsatisfactory?
- What burden of disease required new solutions?
- Why is this topic clinically significant?

## A — ADVANCEMENT (What Exactly Is New)
Extract from the document:
- New drugs, devices, or technologies mentioned
- Updated diagnostic criteria or cut-offs
- New biomarkers or imaging techniques
- Revised clinical guidelines
- Novel procedural techniques
- AI/ML or digital health applications

## P — PROOF (Evidence: Trials + Guidelines)
From the document, present:
- Landmark trials mentioned (year, results, effect size)
- Guideline updates cited
- Meta-analyses or systematic reviews referenced
- Real-world data presented
- Strength of evidence

## I — IMPLEMENTATION (Indian/Hospital Context)
Practical applicability:
- Cost considerations
- Availability in Indian healthcare setting
- Infrastructure and training requirements
- Workflow modifications needed
- Resource-limited setting adaptations

## D — DIRECTION (Future Research & Developments)
From the document:
- Ongoing trials mentioned
- Future research directions
- Emerging technologies
- Pipeline agents or interventions
- Unanswered questions

## PESTLE SNAPSHOT (Brief)
One line each:
- **P**olitical: Policy implications
- **E**conomic: Cost impact
- **S**ocial: Patient/public health impact
- **T**echnological: Tech requirements
- **L**egal: Regulatory/medicolegal
- **E**thical: Key ethical considerations

## TAKE-HOME SUMMARY
- 5-7 key points from the document
- Clinical practice implications
- Before vs After practice change

## DISCUSSION POINTS
- 3-5 questions for audience engagement

Format as clean markdown suitable for Gamma presentation slides.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 6000,
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content || 'Generation failed';
}

// Generate Educational Word document for Critical Appraisal (more detailed + Defense Q&A)
async function generateCriticalAppraisalWordContent(title: string, pptContent: string): Promise<string> {
  const prompt = `You are an expert medical educator. Create a detailed EDUCATIONAL DOCUMENT for a Critical Appraisal journal club that will help the presenter prepare for defense questions.

**Paper Title:** ${title}

**PPT Content Already Generated:**
${pptContent}

Create an EXPANDED educational document with MORE DETAIL than the PPT, covering:

## STUDY OVERVIEW (Expanded)
- Complete background and rationale
- Research question and hypothesis
- Why this study was needed

## METHODOLOGY (Detailed)
- Study design with justification
- Inclusion/exclusion criteria
- Sample size calculation
- Randomization and blinding methods
- Primary and secondary outcomes
- Statistical analysis plan

## RESULTS (Comprehensive)
- Baseline characteristics comparison
- Primary outcome with exact numbers, CI, p-values
- Secondary outcomes
- Subgroup analyses
- Adverse events

## CRITICAL APPRAISAL (In-depth)
### Internal Validity
- Selection bias assessment
- Performance bias assessment
- Detection bias assessment
- Attrition bias assessment
- Reporting bias assessment

### External Validity
- Generalizability to Indian population
- Applicability to your clinical setting

## STRENGTHS AND LIMITATIONS
For EACH strength/limitation:
- Detailed explanation
- Impact on study conclusions

## CLINICAL IMPLICATIONS
- How this changes practice
- Who should receive this intervention
- Who should NOT receive this intervention
- Cost-effectiveness considerations (Indian context)

## DEFENSE Q&A SECTION
Generate 15-20 likely questions an examiner or senior faculty might ask during journal club defense, with detailed model answers:

### Methodology Questions
1. [Question about study design choice]
   **Answer:** [Detailed answer]

### Statistics Questions
2. [Question about statistical methods]
   **Answer:** [Detailed answer with explanation]

### Results Interpretation Questions
3. [Question about interpreting the results]
   **Answer:** [Practical answer]

### Critical Thinking Questions
4. [Challenging question about biases/limitations]
   **Answer:** [Balanced answer]

### Clinical Application Questions
5. [Question about applying to clinical practice]
   **Answer:** [Context-specific answer]

Continue with more questions covering all aspects...

## KEY REFERENCES
List 10-15 related key papers with full citations in Vancouver style.

Format as clean text suitable for Word document. Be comprehensive and examination-oriented.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 8000,
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content || 'Generation failed';
}

// Generate Educational Word document for Recent Advances (more detailed + Defense Q&A)
async function generateRecentAdvancesWordContent(topic: string, subject: string, pptContent: string): Promise<string> {
  const prompt = `You are an expert medical educator. Create a detailed EDUCATIONAL DOCUMENT for a "Recent Advances" seminar that will help the presenter prepare for defense questions.

**Topic:** ${topic}
**Subject/Specialty:** ${subject}

**PPT Content Already Generated:**
${pptContent}

Create an EXPANDED educational document with MORE DETAIL than the PPT, covering:

## R — RATIONALE (Expanded)
- Detailed epidemiology and disease burden
- Historical context of management approaches
- Why previous approaches were inadequate
- The unmet clinical need

## A — ADVANCEMENT (Detailed)
For EACH advancement mentioned:
- Mechanism of action (detailed)
- Pharmacokinetics/pharmacodynamics if drug
- Technical specifications if device
- Comparison with older approaches (table format)
- Advantages and disadvantages

## P — PROOF (Comprehensive Evidence)
For EACH major trial:
- Full citation
- Study design and methodology
- Primary and secondary endpoints
- Key results with exact numbers
- Limitations of the study
- Level of evidence

## I — IMPLEMENTATION (Practical Guide)
- Step-by-step implementation protocol
- Cost comparison (Indian context, approximate INR)
- Where available in India (institutions/cities)
- Training requirements
- Common pitfalls and how to avoid them

## D — DIRECTION (In-depth)
- Detailed pipeline review
- Expected timeline for new developments
- Research gaps that need addressing

## PESTLE ANALYSIS (Detailed)
Expand each point with 2-3 sentences:
- Political implications
- Economic considerations
- Social impact
- Technological requirements
- Legal/regulatory aspects
- Ethical dilemmas

## DEFENSE Q&A SECTION
Generate 15-20 likely questions an examiner or senior faculty might ask during seminar defense, with detailed model answers:

### Basic Understanding Questions
1. [Question about mechanism]
   **Answer:** [Detailed answer]

### Evidence-Based Questions
2. [Question about trials/evidence]
   **Answer:** [Detailed answer with numbers]

### Clinical Application Questions
3. [Question about when to use/not use]
   **Answer:** [Practical answer]

### Critical Thinking Questions
4. [Challenging question about limitations]
   **Answer:** [Balanced answer]

### Indian Context Questions
5. [Question about applicability in India]
   **Answer:** [Context-specific answer]

Continue with more questions covering all aspects...

## KEY REFERENCES
List 10-15 key papers with full citations in Vancouver style.

Format as clean text suitable for Word document. Be comprehensive and examination-oriented.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 8000,
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content || 'Generation failed';
}

// Helper function to parse markdown table into rows
function parseMarkdownTable(lines: string[], startIndex: number): { table: Table | null; endIndex: number } {
  const tableLines: string[] = [];
  let i = startIndex;

  // Collect all table lines (lines starting with |)
  while (i < lines.length && lines[i].trim().startsWith('|')) {
    tableLines.push(lines[i].trim());
    i++;
  }

  if (tableLines.length < 2) {
    return { table: null, endIndex: startIndex };
  }

  // Parse table rows
  const rows: string[][] = [];
  for (const line of tableLines) {
    // Skip separator line (|---|---|)
    if (/^\|[\s-:|]+\|$/.test(line)) continue;

    const cells = line
      .split('|')
      .filter((cell, idx, arr) => idx > 0 && idx < arr.length - 1) // Remove empty first/last from split
      .map(cell => cell.trim());

    if (cells.length > 0) {
      rows.push(cells);
    }
  }

  if (rows.length === 0) {
    return { table: null, endIndex: startIndex };
  }

  // Create Word table
  const tableRows = rows.map((row, rowIndex) => {
    return new TableRow({
      children: row.map(cellText => {
        return new TableCell({
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: cellText.replace(/\*\*/g, ''),
                  bold: rowIndex === 0, // Header row is bold
                  size: 20,
                }),
              ],
            }),
          ],
          verticalAlign: VerticalAlign.CENTER,
          shading: rowIndex === 0 ? { fill: '4F46E5', color: 'FFFFFF' } : undefined,
        });
      }),
    });
  });

  const table = new Table({
    rows: tableRows,
    width: { size: 0, type: WidthType.AUTO },
  });

  return { table, endIndex: i };
}

// Convert markdown to Word document
function createWordDocument(title: string, content: string, mode: 'critical_appraisal' | 'recent_advances'): Document {
  const sections: (Paragraph | Table)[] = [];

  // Title
  sections.push(
    new Paragraph({
      children: [new TextRun({ text: title, bold: true, size: 32 })],
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
    })
  );

  // Subtitle
  const modeLabel = mode === 'critical_appraisal' ? 'Critical Appraisal' : 'Recent Advances (R-A-P-I-D Framework)';
  sections.push(
    new Paragraph({
      children: [new TextRun({ text: modeLabel, italics: true, size: 24, color: '666666' })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 600 },
    })
  );

  // Parse content and convert to paragraphs
  const lines = content.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmedLine = line.trim();

    if (!trimmedLine) {
      sections.push(new Paragraph({ spacing: { after: 200 } }));
      i++;
      continue;
    }

    // Check for table (line starts with |)
    if (trimmedLine.startsWith('|')) {
      const { table, endIndex } = parseMarkdownTable(lines, i);
      if (table) {
        sections.push(new Paragraph({ spacing: { after: 100 } })); // Space before table
        sections.push(table);
        sections.push(new Paragraph({ spacing: { after: 200 } })); // Space after table
        i = endIndex;
        continue;
      }
    }

    // Handle headings
    if (trimmedLine.startsWith('## ')) {
      sections.push(
        new Paragraph({
          children: [new TextRun({ text: trimmedLine.replace('## ', ''), bold: true, size: 28 })],
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 400, after: 200 },
          border: { bottom: { color: '4F46E5', size: 6, style: BorderStyle.SINGLE } },
        })
      );
    } else if (trimmedLine.startsWith('### ')) {
      sections.push(
        new Paragraph({
          children: [new TextRun({ text: trimmedLine.replace('### ', ''), bold: true, size: 24 })],
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 300, after: 150 },
        })
      );
    } else if (trimmedLine.startsWith('**Answer:**')) {
      sections.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'Answer: ', bold: true, size: 22 }),
            new TextRun({ text: trimmedLine.replace('**Answer:**', '').trim(), size: 22 }),
          ],
          spacing: { after: 200 },
          indent: { left: 720 },
        })
      );
    } else if (trimmedLine.startsWith('- **') || trimmedLine.startsWith('* **')) {
      // Bold list item
      const match = trimmedLine.match(/^[-*]\s*\*\*([^*]+)\*\*:?\s*(.*)$/);
      if (match) {
        sections.push(
          new Paragraph({
            children: [
              new TextRun({ text: '• ', size: 22 }),
              new TextRun({ text: match[1] + ': ', bold: true, size: 22 }),
              new TextRun({ text: match[2], size: 22 }),
            ],
            spacing: { after: 100 },
            indent: { left: 360 },
          })
        );
      }
    } else if (trimmedLine.startsWith('- ') || trimmedLine.startsWith('* ')) {
      sections.push(
        new Paragraph({
          children: [new TextRun({ text: '• ' + trimmedLine.substring(2), size: 22 })],
          spacing: { after: 100 },
          indent: { left: 360 },
        })
      );
    } else if (/^\d+\.\s/.test(trimmedLine)) {
      // Numbered list (likely Q&A)
      const questionMatch = trimmedLine.match(/^(\d+)\.\s*(.+)$/);
      if (questionMatch) {
        sections.push(
          new Paragraph({
            children: [
              new TextRun({ text: questionMatch[1] + '. ', bold: true, size: 22 }),
              new TextRun({ text: questionMatch[2], bold: true, size: 22, color: '4F46E5' }),
            ],
            spacing: { before: 200, after: 100 },
          })
        );
      }
    } else {
      // Regular paragraph
      sections.push(
        new Paragraph({
          children: [new TextRun({ text: trimmedLine.replace(/\*\*/g, ''), size: 22 })],
          spacing: { after: 150 },
        })
      );
    }

    i++;
  }

  return new Document({
    sections: [{
      properties: {},
      children: sections,
    }],
  });
}

// Call Gamma API - different instructions for different modes
// Returns immediately with generationId, use pollGammaGeneration for completion
async function startGammaGeneration(markdown: string, title: string, mode: 'critical_appraisal' | 'recent_advances'): Promise<{ generationId: string } | null> {
  const apiKey = process.env.GAMMA_API_KEY;
  if (!apiKey) {
    console.log('[Generate] No GAMMA_API_KEY, skipping PPT generation');
    return null;
  }

  const additionalInstructions = mode === 'critical_appraisal'
    ? 'Add critical appraisal checklist compulsorily. Include CONSORT/STROBE/PRISMA checklist based on study type.'
    : 'Follow R-A-P-I-D framework structure (Rationale, Advancement, Proof, Implementation, Direction). Include comparison tables, algorithms, and flowcharts where relevant. Make visually engaging for medical seminar.';

  try {
    const generateRes = await fetch('https://public-api.gamma.app/v1.0/generations', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputText: markdown,
        textMode: 'preserve',
        format: 'presentation',
        numCards: 30,
        additionalInstructions,
        textOptions: {
          amount: 'detailed',
          tone: 'educational',
          audience: 'medical postgraduate students'
        },
        imageOptions: {
          source: 'aiGenerated',
          model: 'luma-photon-flash-1',
          style: 'illustration'
        },
        cardOptions: { dimensions: '16x9' },
        themeId: 'zephyr',
        exportAs: 'pptx'
      }),
    });

    if (!generateRes.ok) {
      const errorText = await generateRes.text();
      console.error('[Gamma] Generate failed:', errorText);
      return null;
    }

    const generateData = await generateRes.json();
    const generationId = generateData.generationId || generateData.id;
    console.log(`[Gamma] Generation started: ${generationId}`);
    return { generationId };
  } catch (error) {
    console.error('[Gamma] Start error:', error);
    return null;
  }
}

// Poll Gamma for completion with timeout (used for quick polling within request timeout)
// Returns result if completed within timeoutMs, otherwise returns pending status
async function pollGammaWithTimeout(generationId: string, timeoutMs: number = 40000): Promise<{ status: 'completed' | 'pending' | 'failed'; url?: string }> {
  const apiKey = process.env.GAMMA_API_KEY;
  if (!apiKey) return { status: 'failed' };

  const startTime = Date.now();
  const pollInterval = 2000; // 2 seconds

  while (Date.now() - startTime < timeoutMs) {
    try {
      const statusRes = await fetch(`https://public-api.gamma.app/v1.0/generations/${generationId}`, {
        headers: { 'X-API-KEY': apiKey },
      });

      if (statusRes.ok) {
        const status = await statusRes.json();
        if (status.status === 'completed' && (status.exportUrl || status.gammaUrl)) {
          const pptxUrl = status.exportUrl || status.gammaUrl;
          console.log(`[Gamma] Completed: ${pptxUrl} (credits: ${status.credits?.remaining})`);
          return { status: 'completed', url: pptxUrl };
        } else if (status.status === 'failed') {
          console.error('[Gamma] Generation failed:', status.error || 'Unknown error');
          return { status: 'failed' };
        }
      }
    } catch (err) {
      console.error('[Gamma] Poll error:', err);
    }

    await new Promise(r => setTimeout(r, pollInterval));
  }

  console.log(`[Gamma] Still pending after ${timeoutMs}ms, will continue in background`);
  return { status: 'pending' };
}

// Legacy function for backward compatibility - polls until completion (long timeout)
async function createGammaPresentation(markdown: string, title: string, mode: 'critical_appraisal' | 'recent_advances'): Promise<{ url: string; id: string } | null> {
  const startResult = await startGammaGeneration(markdown, title, mode);
  if (!startResult) return null;

  const apiKey = process.env.GAMMA_API_KEY;
  if (!apiKey) return null;

  // Poll for completion (150 iterations × 2s = 300s / 5 min max)
  for (let i = 0; i < 150; i++) {
    await new Promise(r => setTimeout(r, 2000));

    try {
      const statusRes = await fetch(`https://public-api.gamma.app/v1.0/generations/${startResult.generationId}`, {
        headers: { 'X-API-KEY': apiKey },
      });

      if (!statusRes.ok) continue;

      const status = await statusRes.json();
      if (status.status === 'completed' && (status.exportUrl || status.gammaUrl)) {
        const pptxUrl = status.exportUrl || status.gammaUrl;
        console.log(`[Gamma] Completed: ${pptxUrl} (credits: ${status.credits?.remaining})`);
        return { url: pptxUrl, id: startResult.generationId };
      } else if (status.status === 'failed') {
        console.error('[Gamma] Generation failed:', status.error || 'Unknown error');
        return null;
      }
    } catch (err) {
      console.error('[Gamma] Poll error:', err);
    }
  }

  console.error('[Gamma] Generation timed out after 300 seconds');
  return null;
}

async function downloadFile(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to download file');
  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function uploadToSupabase(
  supabase: Awaited<ReturnType<typeof createClient>>,
  fileName: string,
  buffer: Buffer,
  contentType: string
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('journal-club-files')
    .upload(fileName, buffer, {
      contentType,
      upsert: true,
    });

  if (error) {
    console.error('[Supabase] Upload error:', error);
    return null;
  }

  const { data: urlData } = await supabase.storage
    .from('journal-club-files')
    .createSignedUrl(data.path, 60 * 60 * 48);

  return urlData?.signedUrl || null;
}

async function sendDownloadEmail(
  email: string,
  title: string,
  pptUrl: string | null,
  wordUrl: string | null,
  mode: 'critical_appraisal' | 'recent_advances'
): Promise<boolean> {
  try {
    await sendDownloadEmailResend(email, title, pptUrl, wordUrl, mode);
    return true;
  } catch (error) {
    console.error('[Email] Error:', error);
    return false;
  }
}

export async function POST(request: NextRequest) {
  let pdfFilePath: string | null = null;
  const requestId = generateRequestId();
  const startTime = Date.now();
  let paperTitle = '';
  let inputType: 'doi' | 'pdf' | 'topic' = 'doi';
  let trackedOrderId: string | undefined;
  let trackedUserEmail: string | undefined;

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({
        success: false,
        error: 'Please sign in to generate presentations',
        requestId
      }, { status: 401 });
    }

    const userEmail = user.email;
    trackedUserEmail = userEmail; // Track for error handling
    if (!userEmail) {
      return NextResponse.json({
        success: false,
        error: 'User email not found',
        requestId
      }, { status: 400 });
    }

    logStep(requestId, 'Parsing request', 1);
    const body = await request.json();
    const { input, isPdfUpload, mode = 'critical_appraisal', topic, subject, orderId, paperMetadata: passedMetadata, cachedPdfUrl } = body;
    trackedOrderId = orderId; // Track for error handling

    // Validate mode
    const validMode = mode === 'recent_advances' ? 'recent_advances' : 'critical_appraisal';
    logStep(requestId, `Mode: ${validMode}`, 2);

    // For topic-based recent advances, we don't need input
    if (validMode === 'recent_advances' && topic && subject) {
      console.log(`[Generate] Recent Advances from topic: ${topic} (${subject})`);

      const { title, content } = await generateRecentAdvancesFromTopic(topic, subject);
      console.log(`[Generate] Generated ${content.length} chars for topic`);

      // Generate PPT via Gamma
      const gammaResult = await createGammaPresentation(content, title, validMode);

      const timestamp = Date.now();
      let storedPptUrl: string | null = null;
      if (gammaResult?.url) {
        const pptBuffer = await downloadFile(gammaResult.url);
        const fileName = `${user.id}/${timestamp}/recent-advances.pptx`;
        storedPptUrl = await uploadToSupabase(supabase, fileName, pptBuffer, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
      }

      // Generate Educational Word document with Defense Q&A
      console.log(`[Generate] Creating Educational Word document...`);
      const wordContent = await generateRecentAdvancesWordContent(topic, subject, content);
      const wordDoc = createWordDocument(title, wordContent, validMode);
      const wordBuffer = await Packer.toBuffer(wordDoc);
      const wordFileName = `${user.id}/${timestamp}/recent-advances-educational.docx`;
      const storedWordUrl = await uploadToSupabase(supabase, wordFileName, Buffer.from(wordBuffer), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      console.log(`[Generate] Word document uploaded: ${storedWordUrl ? 'success' : 'failed'}`);

      const emailSent = await sendDownloadEmail(userEmail, title, storedPptUrl || gammaResult?.url || null, storedWordUrl, validMode);

      return NextResponse.json({
        success: true,
        paperTitle: title,
        gammaPptUrl: storedPptUrl || gammaResult?.url || null,
        wordUrl: storedWordUrl,
        emailSent,
        message: emailSent
          ? `Recent Advances presentation generated! Download links sent to ${userEmail}`
          : 'Presentation generated! Download using the links below.',
      });
    }

    // For PDF or DOI based generation
    if (!input) {
      return NextResponse.json({ success: false, error: 'Input is required' }, { status: 400 });
    }

    // Verify payment if orderId provided
    if (orderId) {
      const { data: presentation, error: presentationError } = await supabase
        .from('jc_presentations')
        .select('*')
        .eq('id', orderId)
        .eq('user_id', user.id)
        .single();

      if (presentationError || !presentation) {
        return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
      }

      const isOwner = user.email === 'nayanlc19@gmail.com';
      // Check payment_status field (valid values: pending, paid, failed, refunded)
      if (!isOwner && presentation.payment_status !== 'paid') {
        return NextResponse.json({ success: false, error: 'Payment not completed' }, { status: 402 });
      }
    }

    let paperTitle: string;
    let generatedContent: string;

    if (isPdfUpload) {
      pdfFilePath = input;
      console.log(`[Generate] Processing uploaded PDF: ${input}`);

      const pdfText = await extractPdfText(input);
      const lines = pdfText.split('\n').filter((l: string) => l.trim());
      paperTitle = sanitizeContent(lines[0] || 'Uploaded Paper', 200);

      if (validMode === 'critical_appraisal') {
        generatedContent = await generateCriticalAppraisal({
          title: paperTitle,
          content: sanitizeContent(pdfText),
          authors: ['From uploaded PDF'],
          isFullText: true,
        });
      } else {
        generatedContent = await generateRecentAdvancesFromPdf({
          title: paperTitle,
          content: sanitizeContent(pdfText),
        });
      }

      console.log(`[Generate] Generated ${generatedContent.length} chars from PDF`);
    } else {
      // Handle DOI (only for critical appraisal)
      if (!DOI_REGEX.test(input)) {
        return NextResponse.json({
          success: false,
          error: 'Currently only DOI input is supported. Enter a DOI like 10.1056/NEJMoa2302392'
        }, { status: 400 });
      }

      console.log(`[Generate] Starting for DOI: ${input}`);

      // Use passed metadata from OpenAlex if available, otherwise fallback to CrossRef
      let title: string;
      let abstract: string;
      let authors: string[];

      if (passedMetadata?.title && passedMetadata?.abstract) {
        console.log(`[Generate] Using passed OpenAlex metadata`);
        title = passedMetadata.title;
        abstract = passedMetadata.abstract;
        authors = passedMetadata.authors || [];
      } else {
        console.log(`[Generate] Fetching from CrossRef`);
        const crossRefData = await fetchPaperAbstract(input.trim());
        title = crossRefData.title;
        abstract = crossRefData.abstract;
        authors = crossRefData.authors;
      }

      paperTitle = sanitizeContent(title, 500);

      // Try to get PDF - first from cache, then fetch fresh
      let pdfBuffer: Buffer | null = null;
      let pdfSource = 'unknown';

      // Check if we have a cached PDF URL from validation
      if (cachedPdfUrl) {
        console.log(`[Generate] Using cached PDF from validation: ${cachedPdfUrl.substring(0, 80)}...`);
        try {
          const cachedRes = await fetch(cachedPdfUrl);
          if (cachedRes.ok) {
            const arrayBuffer = await cachedRes.arrayBuffer();
            pdfBuffer = Buffer.from(arrayBuffer);
            pdfSource = 'Supabase cache';
            console.log(`[Generate] Loaded ${pdfBuffer.length} bytes from cache`);
          }
        } catch (cacheErr) {
          console.log(`[Generate] Cache fetch failed, will try fresh fetch:`, cacheErr);
        }
      }

      // If no cached PDF, fetch fresh
      let htmlContent: string | null = null;
      if (!pdfBuffer) {
        console.log(`[Generate] Fetching fresh PDF for DOI: ${input}`);
        const { fetchPdfForDoi } = await import('@/lib/journal-club/pdf-fetcher');
        const pdfResult = await fetchPdfForDoi(input);

        if (pdfResult.success && pdfResult.pdfBuffer) {
          pdfBuffer = pdfResult.pdfBuffer;
          pdfSource = pdfResult.source || 'fresh fetch';
        } else if (pdfResult.htmlContent && pdfResult.htmlContent.length > 2000) {
          // No PDF but we have HTML content from the publisher page
          htmlContent = pdfResult.htmlContent;
          pdfSource = pdfResult.source || 'HTML extraction';
          console.log(`[Generate] No PDF, but HTML content available: ${htmlContent.length} chars from ${pdfSource}`);
        }
      }

      if (pdfBuffer) {
        console.log(`[Generate] PDF obtained from ${pdfSource}, extracting text...`);

        // Save PDF temporarily to /tmp (works on Render)
        const tempPdfPath = path.join('/tmp', `temp_${Date.now()}.pdf`);
        const fs = await import('fs/promises');
        await fs.writeFile(tempPdfPath, pdfBuffer);
        pdfFilePath = tempPdfPath; // Track for cleanup

        try {
          const pdfText = await extractPdfText(tempPdfPath);
          console.log(`[Generate] Extracted ${pdfText.length} chars from PDF`);

          generatedContent = await generateCriticalAppraisal({
            title: paperTitle,
            content: sanitizeContent(pdfText),
            authors,
            isFullText: true,
          });

          console.log(`[Generate] Generated ${generatedContent.length} chars from full PDF`);
        } catch (extractError) {
          console.error(`[Generate] PDF text extraction failed:`, extractError);

          return NextResponse.json({
            success: false,
            error: 'Failed to extract text from PDF. Please try uploading the PDF directly instead.',
            requestId,
            canUploadPdf: true
          }, { status: 422 });
        }
      } else if (htmlContent) {
        // Use HTML content when PDF is not available
        const wordCount = htmlContent.split(/\s+/).filter(w => w.length > 0).length;
        console.log(`[Generate] Using HTML content: ${wordCount} words from ${pdfSource}`);

        // Only proceed if we have enough content (full paper threshold)
        const MIN_WORDS_FOR_FULL_PAPER = 1500;
        if (wordCount >= MIN_WORDS_FOR_FULL_PAPER) {
          generatedContent = await generateCriticalAppraisal({
            title: paperTitle,
            content: sanitizeContent(htmlContent),
            authors,
            isFullText: true,
          });
          console.log(`[Generate] Generated ${generatedContent.length} chars from HTML content`);
        } else {
          console.log(`[Generate] HTML content too short (${wordCount} words) - abstract only`);
          return NextResponse.json({
            success: false,
            error: `Full paper content not available. Only ${wordCount} words found (likely abstract only).\n\nPlease upload the PDF directly using the "Upload PDF" option to generate a complete critical appraisal.`,
            requestId,
            canUploadPdf: true,
            pdfFetchError: 'Only abstract/partial content accessible'
          }, { status: 404 });
        }
      } else {
        console.log(`[Generate] PDF not available - only abstract found`);

        // Don't allow abstract-only generation - require PDF upload
        return NextResponse.json({
          success: false,
          error: `Full PDF not available for this paper. Only abstract is accessible.\n\nPlease upload the PDF directly using the "Upload PDF" option to generate a complete critical appraisal.`,
          requestId,
          canUploadPdf: true,
          pdfFetchError: 'PDF not accessible from any source'
        }, { status: 404 });
      }
    }

    // Start Gamma generation (non-blocking)
    const gammaStartResult = await startGammaGeneration(generatedContent, paperTitle, validMode);

    if (!gammaStartResult) {
      const { code, message } = categorizeError(new Error('Gamma API failed to start generation'));

      if (orderId) {
        await supabase
          .from('jc_presentations')
          .update({
            status: 'error',
            error_message: 'PPT generation failed to start. Contact support for retry or refund.',
          })
          .eq('id', orderId);
      }

      await logGeneration(supabase, {
        userId: user.id,
        requestId,
        service: 'dnb-portal',
        mode: validMode,
        inputType,
        paperTitle,
        status: 'failed',
        currentStep: 'gamma',
        errorCode: code,
        errorMessage: message,
        startedAt: new Date(startTime),
        completedAt: new Date(),
      });

      return NextResponse.json({
        success: false,
        error: 'Failed to start PowerPoint generation. Your payment is safe - contact support@smartdnbprep.com for a retry or refund.',
        requestId,
        step: 'gamma',
        errorCode: code,
        orderId,
      }, { status: 500 });
    }

    // Quick poll for 40 seconds (before Render's 60s timeout)
    // This gives us time to respond even if Gamma is slow
    const quickPollResult = await pollGammaWithTimeout(gammaStartResult.generationId, 40000);

    if (quickPollResult.status === 'failed') {
      if (orderId) {
        await supabase
          .from('jc_presentations')
          .update({
            status: 'error',
            error_message: 'PPT generation failed. Contact support for retry or refund.',
          })
          .eq('id', orderId);
      }

      return NextResponse.json({
        success: false,
        error: 'PowerPoint generation failed. Your payment is safe - contact support@smartdnbprep.com for a retry or refund.',
        requestId,
        step: 'gamma',
        orderId,
      }, { status: 500 });
    }

    // If Gamma is still processing after 40s, return "processing" response
    // The user will get an email when it completes
    if (quickPollResult.status === 'pending') {
      console.log(`[Generate] Gamma still processing, returning early. Generation ID: ${gammaStartResult.generationId}`);

      // Update presentation to processing state with generation ID and content
      // Store generated_content for recovery if background completion fails
      if (orderId) {
        await supabase
          .from('jc_presentations')
          .update({
            status: 'processing',
            gamma_generation_id: gammaStartResult.generationId,
            // Store truncated content for recovery (limit to ~50KB to avoid DB issues)
            generated_content: generatedContent?.substring(0, 50000) || null,
          })
          .eq('id', orderId);
      }

      // Fire off background completion with retry mechanism
      // This will continue polling Gamma and send email when done
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.RENDER_EXTERNAL_URL || 'https://smartdnbprep.onrender.com';
      const completeGammaUrl = `${baseUrl}/api/journal-club/complete-gamma`;

      // Debug: Log what we're sending
      console.log(`[Generate] Preparing background payload - gammaGenerationId: ${gammaStartResult.generationId}, orderId: ${orderId}, contentLength: ${generatedContent?.length || 0}`);

      // NOTE: Don't send full generatedContent in background request - it's already stored in DB
      // Large payloads can cause JSON parsing issues with Next.js body limits
      const completeGammaPayload = {
        gammaGenerationId: gammaStartResult.generationId,
        orderId,
        paperTitle,
        // Don't send generatedContent - complete-gamma will fetch from DB if needed
        // generatedContent is already stored in jc_presentations.generated_content above
        mode: validMode,
        subject: isPdfUpload ? 'From PDF' : (body.subject || 'General Medicine'),
        // Pass user info and secret for internal authentication
        internalSecret: process.env.INTERNAL_API_SECRET,
        userEmail: user.email,
        userId: user.id,
      };

      // Retry function with exponential backoff
      const triggerWithRetry = async (maxRetries = 3) => {
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
          try {
            console.log(`[Generate] Triggering background completion (attempt ${attempt}/${maxRetries}) at ${completeGammaUrl}`);
            const response = await fetch(completeGammaUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(completeGammaPayload),
            });

            if (response.ok) {
              console.log(`[Generate] Background completion triggered successfully on attempt ${attempt}`);
              return;
            }

            // Log error but continue retrying
            const errorText = await response.text().catch(() => 'Unknown error');
            console.error(`[Generate] Background completion attempt ${attempt} failed: ${response.status} - ${errorText}`);

            // Don't retry on 401 (auth error) - that's a config issue
            if (response.status === 401) {
              console.error('[Generate] Authentication failed - check INTERNAL_API_SECRET');
              break;
            }
          } catch (err) {
            console.error(`[Generate] Background completion attempt ${attempt} error:`, err);
          }

          // Exponential backoff: 2s, 4s, 8s
          if (attempt < maxRetries) {
            const delay = Math.pow(2, attempt) * 1000;
            console.log(`[Generate] Retrying in ${delay}ms...`);
            await new Promise(r => setTimeout(r, delay));
          }
        }
        console.error(`[Generate] All ${maxRetries} attempts to trigger background completion failed`);
      };

      // Fire and don't wait (but with retry)
      triggerWithRetry().catch(err => console.error('[Generate] Retry mechanism failed:', err));

      return NextResponse.json({
        success: true,
        requestId,
        paperTitle,
        status: 'processing',
        gammaGenerationId: gammaStartResult.generationId,
        message: 'Your presentation is being generated. You will receive an email with download links in 2-5 minutes.',
      });
    }

    // Gamma completed quickly! Continue with normal flow
    const timestamp = Date.now();
    let storedPptUrl: string | null = null;
    let storedWordUrl: string | null = null;

    if (quickPollResult.url) {
      const pptBuffer = await downloadFile(quickPollResult.url);
      const fileType = validMode === 'critical_appraisal' ? 'critical-appraisal' : 'recent-advances';
      const fileName = `${user.id}/${timestamp}/${fileType}.pptx`;
      storedPptUrl = await uploadToSupabase(supabase, fileName, pptBuffer, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    }

    // Generate Word document for ALL modes (Critical Appraisal and Recent Advances)
    console.log(`[Generate] Creating Educational Word document for ${validMode}...`);
    let wordContent: string;
    if (validMode === 'critical_appraisal') {
      wordContent = await generateCriticalAppraisalWordContent(paperTitle, generatedContent);
    } else {
      const subject = isPdfUpload ? 'From PDF' : (body.subject || 'General Medicine');
      wordContent = await generateRecentAdvancesWordContent(paperTitle, subject, generatedContent);
    }
    const wordDoc = createWordDocument(paperTitle, wordContent, validMode);
    const wordBuffer = await Packer.toBuffer(wordDoc);
    const fileType = validMode === 'critical_appraisal' ? 'critical-appraisal' : 'recent-advances';
    const wordFileName = `${user.id}/${timestamp}/${fileType}-educational.docx`;
    storedWordUrl = await uploadToSupabase(supabase, wordFileName, Buffer.from(wordBuffer), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    console.log(`[Generate] Word document uploaded: ${storedWordUrl ? 'success' : 'failed'}`);

    const emailSent = await sendDownloadEmail(userEmail, paperTitle, storedPptUrl || quickPollResult.url || null, storedWordUrl, validMode);

    // Send PPT status notification to owner (non-blocking)
    if (orderId) {
      sendPptStatusNotificationResend(
        userEmail,
        orderId,
        paperTitle,
        emailSent ? 'success' : 'failed',
        emailSent ? undefined : 'Email delivery failed'
      ).catch(err => console.error('Failed to send PPT status notification:', err));
    }

    if (orderId) {
      await supabase
        .from('jc_presentations')
        .update({
          status: 'done',  // Valid values: pending, processing, done, error
          payment_status: 'paid',
          pptx_url: storedPptUrl || quickPollResult.url,
          pdf_url: storedWordUrl,  // Using pdf_url for Word doc
        })
        .eq('id', orderId);
    }

    // Log success
    const completedAt = new Date();
    await logGeneration(supabase, {
      userId: user.id,
      requestId,
      service: 'dnb-portal',
      mode: validMode,
      inputType,
      paperTitle,
      status: 'success',
      emailSent,
      pptUrl: storedPptUrl || quickPollResult.url,
      wordUrl: storedWordUrl,
      startedAt: new Date(startTime),
      completedAt,
    });

    const modeLabel = validMode === 'critical_appraisal' ? 'Critical Appraisal' : 'Recent Advances';
    return NextResponse.json({
      success: true,
      requestId,
      paperTitle,
      gammaPptUrl: storedPptUrl || quickPollResult.url || null,
      wordUrl: storedWordUrl,
      emailSent,
      message: emailSent
        ? `${modeLabel} presentation generated! Download links sent to ${userEmail}`
        : 'Presentation generated! Download using the links below.',
    });

  } catch (error: unknown) {
    console.error(`[${requestId}] Error:`, error);
    const { code, message, stack } = categorizeError(error);
    const completedAt = new Date();

    // Send PPT failure notification to owner (non-blocking)
    if (trackedOrderId && trackedUserEmail) {
      sendPptStatusNotificationResend(
        trackedUserEmail,
        trackedOrderId,
        paperTitle || 'Unknown paper',
        'failed',
        message
      ).catch(err => console.error('Failed to send PPT failure notification:', err));
    }

    // Log failure
    const supabase = await createClient().catch(() => null);
    if (supabase) {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await logGeneration(supabase, {
          userId: user.id,
          requestId,
          service: 'dnb-portal',
          mode: 'critical_appraisal',
          inputType,
          paperTitle,
          status: 'failed',
          currentStep: 'unknown',
          errorCode: code,
          errorMessage: message,
          errorStack: stack,
          startedAt: new Date(startTime),
          completedAt,
        }).catch(err => console.error('[Log] Failed to log error:', err));
      }
    }

    return NextResponse.json({
      success: false,
      error: message,
      requestId,
      errorCode: code,
      step: 'unknown'
    }, { status: 500 });
  } finally {
    if (pdfFilePath) {
      await cleanupFile(pdfFilePath);
    }
  }
}

export const maxDuration = 300; // 5 minutes
