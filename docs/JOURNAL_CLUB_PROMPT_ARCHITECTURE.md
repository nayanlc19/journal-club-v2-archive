# Journal Club PPT Generator - Prompt Architecture

**Last Updated:** 2025-11-27
**Purpose:** Complete documentation of AI prompt flow for Critical Appraisal and Recent Advances generation

---

## Table of Contents

1. [Overview](#overview)
2. [Current Architecture](#current-architecture)
3. [Critical Appraisal Flow](#critical-appraisal-flow)
4. [Recent Advances Flow](#recent-advances-flow)
5. [Gamma API Integration](#gamma-api-integration)
6. [Suggested System Prompts](#suggested-system-prompts)
7. [Token Usage & Cost Analysis](#token-usage--cost-analysis)

---

## Overview

### Tech Stack (Verified)

| Component | Service | Model/Details |
|-----------|---------|---------------|
| AI Generation | Groq | `openai/gpt-oss-120b` (120B params) |
| PPT Creation | Gamma.app API | 30 slides, `zephyr` theme |
| Word Generation | docx library | In-code generation |
| Email | Resend | Transactional emails |

### Generation Modes

```
┌─────────────────────────────────────────────────────────────────┐
│                    JOURNAL CLUB GENERATOR                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  CRITICAL APPRAISAL                 RECENT ADVANCES              │
│  ─────────────────                  ───────────────              │
│  Input Options:                     Input Options:               │
│  1. PDF Upload [Recommended]        1. Topic Search              │
│  2. Text Paste                      2. PDF Upload                │
│  3. Topic/Trial Search                                           │
│                                                                  │
│  Output:                            Output:                      │
│  - 30-slide PPT (Gamma)             - 30-slide PPT (Gamma)       │
│  - Educational Word Doc             - Educational Word Doc       │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## Current Architecture

### No System Prompts (Current State)

All Groq API calls currently use only `user` role messages:

```typescript
// Current pattern (no system prompt)
const response = await groq.chat.completions.create({
  messages: [{ role: 'user', content: prompt }],
  model: 'openai/gpt-oss-120b',
  temperature: 0.5,
  max_tokens: 8000,
});
```

### Issues with Current Approach

1. **Inconsistent tone** across sections
2. **Repeated instructions** in each prompt (wastes tokens)
3. **No persona control** - model behavior varies
4. **Mixed formatting** - some sections better formatted than others

---

## Critical Appraisal Flow

### Complete Data Flow

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        CRITICAL APPRAISAL GENERATION                          │
└──────────────────────────────────────────────────────────────────────────────┘

     INPUT
       │
       ▼
┌─────────────────┐
│  PDF / Text /   │
│  Topic Search   │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                    PARALLEL GROQ CALLS (14 sections)                         │
│                                                                              │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐            │
│  │ Clinical    │ │ Bottom      │ │ Executive   │ │ Paper       │            │
│  │ Question    │ │ Line        │ │ Summary     │ │ Basics      │            │
│  │ (PICO)      │ │             │ │             │ │             │            │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘            │
│                                                                              │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐            │
│  │ Study       │ │ Historical  │ │ Critical    │ │ Methods     │            │
│  │ Design      │ │ Context     │ │ Appraisal   │ │ Deep-Dive   │            │
│  │             │ │             │ │ Checklist   │ │ (Teaching)  │            │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘            │
│                                                                              │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐            │
│  │ Results     │ │ Critical    │ │ Criticisms  │ │ Impact &    │            │
│  │ Interpre-   │ │ Analysis    │ │ & Limits    │ │ Evidence    │            │
│  │ tation      │ │             │ │             │ │             │            │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘            │
│                                                                              │
│  ┌─────────────┐ ┌─────────────┐                                            │
│  │ Defense     │ │ Funding &   │                                            │
│  │ Questions   │ │ COI         │                                            │
│  └─────────────┘ └─────────────┘                                            │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         COMBINED MARKDOWN                                    │
│                                                                              │
│  ## Paper Basics                                                             │
│  ## Executive Summary                                                        │
│    ### Clinical Question (PICO)                                              │
│    ### Key Takeaway                                                          │
│    ### Overview                                                              │
│  ## Study Design                                                             │
│  ## Historical Context                                                       │
│  ## Methods Deep-Dive                                                        │
│  ## Results Interpretation                                                   │
│  ## Critical Appraisal Checklist (CASP + RoB2 + EQUATOR)                    │
│  ## Critical Analysis                                                        │
│  ## Criticisms & Limitations                                                 │
│  ## Impact & Current Evidence                                                │
│  ## Funding & Conflicts of Interest                                          │
│  ## Research Methodology Glossary                                            │
│  ## Defense Q&A                                                              │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
         │
         ├───────────────────────────────────┐
         ▼                                   ▼
┌─────────────────────┐           ┌─────────────────────┐
│    GAMMA API        │           │  WORD GENERATION    │
│                     │           │                     │
│  - 30 slides        │           │  Takes PPT content  │
│  - zephyr theme     │           │  + EXPANDS with:    │
│  - AI images        │           │  - More detail      │
│  - 16:9 format      │           │  - 15-20 Q&A        │
│  - PPTX export      │           │  - References       │
│                     │           │                     │
└─────────┬───────────┘           └─────────┬───────────┘
          │                                 │
          ▼                                 ▼
┌─────────────────────┐           ┌─────────────────────┐
│   30-Slide PPT      │           │  Educational Word   │
│   (via Gamma)       │           │  (via docx lib)     │
└─────────────────────┘           └─────────────────────┘
          │                                 │
          └────────────┬────────────────────┘
                       ▼
              ┌─────────────────┐
              │  Upload to      │
              │  Supabase       │
              └────────┬────────┘
                       │
                       ▼
              ┌─────────────────┐
              │  Email via      │
              │  Resend         │
              └─────────────────┘
```

### Individual Section Prompts (Current)

#### 1. Clinical Question (PICO)

```typescript
// Function: generateClinicalQuestion()
// Temperature: 0.3 | Max Tokens: 1800

const prompt = `Extract the clinical question from this research paper using PICO format.

${paper.content}

Format as a markdown table:

| Component | Description |
|-----------|-------------|
| **P** - Population | [Specific patient group] |
| **I** - Intervention | [Treatment/exposure being studied] |
| **C** - Comparison | [Control group/alternative] |
| **O** - Outcome | [Primary outcome measured] |

**Clinical Question:** [One sentence combining PICO]`;
```

#### 2. Bottom Line

```typescript
// Function: generateBottomLine()
// Temperature: 0.5 | Max Tokens: 900

const prompt = `What is the single most important takeaway from this study?

${paper.content}

Provide a 2-3 sentence "bottom line" that a busy clinician needs to know.
Focus on: What changed? For whom? By how much?`;
```

#### 3. Executive Summary

```typescript
// Function: generateExecutiveSummary()
// Temperature: 0.7 | Max Tokens: 3000

const prompt = `Create a comprehensive executive summary of this research paper.

${paper.content}

Include:
- Study objective
- Design and methodology (brief)
- Key findings with numbers
- Main conclusions
- Clinical implications

Keep it under 500 words but comprehensive.`;
```

#### 4. Paper Basics

```typescript
// Function: generatePaperBasics()
// Temperature: 0.3 | Max Tokens: 2400

const prompt = `Extract basic paper information as a markdown table.

${paper.content}

| Field | Value |
|-------|-------|
| Title | [Full title] |
| Authors | [First author et al.] |
| Journal | [Journal name] |
| Year | [Publication year] |
| Study Type | [RCT/Cohort/etc.] |
| Sample Size | [N = X] |
| Follow-up | [Duration] |
| Funding | [Source] |`;
```

#### 5. Study Design

```typescript
// Function: generateStudyDesign()
// Temperature: 0.3 | Max Tokens: 1800

const prompt = `Analyze and explain the study design.

${paper.content}

Cover:
- Type of study (RCT, cohort, case-control, etc.)
- Randomization method (if applicable)
- Blinding (single/double/none)
- Control group
- Primary endpoint
- Follow-up duration

Explain WHY this design was appropriate for the research question.`;
```

#### 6. Historical Context

```typescript
// Function: generateHistoricalContext()
// Temperature: 0.6 | Max Tokens: 6000

const prompt = `Explain the historical context BEFORE this study was conducted.

${paper.content}

| Aspect | Context Leading Up to the Study |
|--------|----------------------------------|
| Unmet Clinical Problem | What problem existed? |
| Scientific Gap | What was unknown or uncertain? |
| Prevailing Belief/Practice | What was standard practice before this? |
| Specific Aims | What did the researchers aim to answer? |

Focus ONLY on context leading up to the study. Do NOT discuss results or impact.`;
```

#### 7. Critical Appraisal Checklist (3-Tier)

```typescript
// Function: generateCriticalAppraisalChecklist()
// Temperature: 0.5 | Max Tokens: 8000

const prompt = `Perform a 3-tier critical appraisal of this study.

${paper.content.substring(0, 6000)}

### Tier 1: CASP Quick Appraisal

First, identify the study type and use appropriate CASP checklist.

| Question | Answer | Evidence | Why It Matters |
|----------|--------|----------|----------------|
| Did the study address a clearly focused issue? | ✅/❌/⚠️ | [Evidence] | [Explanation] |
| Was the cohort recruited acceptably? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Was exposure accurately measured? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Was outcome accurately measured? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Have confounding factors been identified? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Was follow-up complete and long enough? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Are results precise (CI reported)? | ✅/❌/⚠️ | [Evidence] | [Why important] |
| Are results applicable to local population? | ✅/❌/⚠️ | [Evidence] | [Why important] |

**Overall CASP Score:** X/8 (XX%)

---

### Tier 2: Risk of Bias (RCTs only)

Cochrane RoB 2 domains: Randomization, Deviations, Missing data, Measurement, Reporting

---

### Tier 3: EQUATOR Guideline Compliance

CONSORT (RCT), STROBE (observational), or PRISMA (systematic review)

| Item # | Requirement | Status | Evidence |
|--------|------------|--------|----------|
| 1 | Title indicates study design | YES/NO/PARTIAL | [Evidence] |
| ... | ... | ... | ... |

**Compliance Score:** X/Y items (XX%)`;
```

#### 8. Methods Deep-Dive (Teaching Style)

```typescript
// Function: generateMethodsDeepDive()
// Temperature: 0.7 | Max Tokens: 8000

const prompt = `You are a 140 IQ professor teaching 90 IQ medical students.
TEACH methodology and biostatistics using MARKDOWN TABLES. Explain with analogies.

${paper.content.substring(0, 5000)}

## Study Design

| Aspect | Explanation |
|--------|-------------|
| Type | [Cohort/RCT/etc] |
| What This Means | [Teach like explaining to confused student - WHY this design?] |
| Goal | [What question were they trying to answer] |
| Analogy | [Real-world comparison that makes it click] |

## Sample Size Concepts (Teaching Table)

| Concept | Plain English Explanation with Analogy |
|---------|----------------------------------------|
| Alpha α | [Explain false alarm rate with analogy] |
| Beta β | [Explain missed opportunity rate with analogy] |
| Power | [Explain ability to detect real effect] |
| Effect Size | [How BIG a difference matters clinically] |

## Statistical Analysis (TEACH not just list)

| Test Method | What It Does (Plain English) | Why Used Here | Results |
|-------------|------------------------------|---------------|---------|
| [Method 1] | [Explain with analogy] | [Why makes sense] | [HR/OR = X means...] |`;
```

#### 9. Results Interpretation

```typescript
// Function: generateResultsInterpretation()
// Temperature: 0.5 | Max Tokens: 8000

const prompt = `Analyze ALL statistical results using MARKDOWN TABLES.

${paper.content}

### Primary Outcomes

| Outcome | Intervention | Control | Effect Size | 95% CI | P-value | Interpretation |
|---------|--------------|---------|-------------|--------|---------|----------------|
| [Name] | X% (n/N) | Y% (n/N) | RR/HR/OR: Z | A to B | p=C | [Plain language] |

### Secondary Outcomes

| Outcome | Result | Statistical Significance | Interpretation |
|---------|--------|-------------------------|----------------|
| [Name] | X vs Y | p=Z, 95% CI [A, B] | [Explanation] |

### Key Statistical Measures

| Measure | Value | Clinical Meaning |
|---------|-------|------------------|
| Hazard Ratio (HR) | X.XX (95% CI: A-B) | [Plain language] |
| Number Needed to Treat (NNT) | XX | [Treat X patients to help 1] |
| Absolute Risk Reduction | X% | [Real-world impact] |`;
```

#### 10. Critical Analysis

```typescript
// Function: generateCriticalAnalysis()
// Temperature: 0.6 | Max Tokens: 4000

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
```

#### 11. Criticisms

```typescript
// Function: generateCriticisms()
// Temperature: 0.5 | Max Tokens: 2400

const prompt = `Identify 4-6 key criticisms or limitations of this study.

${paper.content}

Provide as a simple bulleted list. Each criticism should be:
- One clear limitation or methodological concern
- Brief (1-2 sentences)
- Clinically relevant

Focus on the most important issues that affect interpretation.`;
```

#### 12. Impact & Current Evidence

```typescript
// Function: generateImpactAndEvidence()
// Temperature: 0.6 | Max Tokens: 6000

const prompt = `Analyze the real-world impact of this research.

${paper.content.substring(0, 5000)}

### Trial Performance & Outcomes
- Did the trial succeed or fail?
- Were there unexpected findings?
- How strong was the evidence?

### Impact on Clinical Practice
- How did this change medical practice or guidelines?
- What level of evidence does it represent?
- Which guidelines changed because of this?

### Current Evidence (2025)
- Has this been replicated or contradicted?
- What do current guidelines say?
- What's the current state-of-the-art?`;
```

#### 13. Defense Questions

```typescript
// Function: generateDefenseQuestions()
// Temperature: 0.7 | Max Tokens: 4000

const prompt = `Generate 10-12 challenging questions an examiner might ask about this study.

${paper.content.substring(0, 4000)}

For each question, provide:
1. The question
2. A model answer (2-3 sentences)

Cover:
- Methodology critiques
- Statistical interpretation
- Clinical applicability
- Biases and limitations
- Alternative approaches`;
```

#### 14. Funding & COI

```typescript
// Function: generateFunding()
// Temperature: 0.3 | Max Tokens: 1200

const prompt = `Extract funding and conflict of interest information.

${paper.content}

| Aspect | Details |
|--------|---------|
| Funding Source | [Who paid for this study?] |
| Industry Involvement | [Any pharma/device company role?] |
| Author COIs | [Disclosed conflicts] |
| Potential Bias | [How might funding affect results?] |`;
```

---

## Recent Advances Flow

### R-A-P-I-D Framework

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        RECENT ADVANCES GENERATION                             │
└──────────────────────────────────────────────────────────────────────────────┘

     INPUT
       │
       ├─── Topic + Subject ───► Single Groq Call (R-A-P-I-D prompt)
       │
       └─── PDF Upload ───────► Single Groq Call (PDF-based R-A-P-I-D)
                │
                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         R-A-P-I-D CONTENT                                    │
│                                                                              │
│  ## R — RATIONALE (Why This Advance Matters)                                │
│  - Gap that existed previously                                               │
│  - Unsatisfactory patient outcomes                                           │
│  - Burden of disease                                                         │
│  - Major trials/discoveries that changed practice                            │
│                                                                              │
│  ## A — ADVANCEMENT (What Exactly Is New)                                   │
│  - New drugs (mechanism, dosing, advantages)                                 │
│  - New devices/technologies                                                  │
│  - Updated diagnostic criteria                                               │
│  - New biomarkers, imaging techniques                                        │
│  - AI/ML applications                                                        │
│                                                                              │
│  ## P — PROOF (Evidence: Trials + Guidelines)                               │
│  - Landmark trials (year, results, NNT)                                      │
│  - Guideline updates (society, year, recommendations)                        │
│  - Meta-analyses, registry data                                              │
│  - Strength of recommendation (Grade A/B/C)                                  │
│                                                                              │
│  ## I — IMPLEMENTATION (Indian/Hospital Context)                            │
│  - Cost considerations in Indian healthcare                                  │
│  - Drug/device availability in India                                         │
│  - Training/infrastructure requirements                                      │
│  - Resource-limited setting adaptations                                      │
│                                                                              │
│  ## D — DIRECTION (Future Research)                                         │
│  - Pipeline agents (Phase 2/3 trials)                                        │
│  - Ongoing trials to watch                                                   │
│  - AI and digital health tools                                               │
│  - Personalized medicine approaches                                          │
│                                                                              │
│  ## PESTLE SNAPSHOT                                                          │
│  - Political, Economic, Social, Technological, Legal, Ethical               │
│                                                                              │
│  ## TAKE-HOME SUMMARY                                                        │
│  - 5-7 key points                                                            │
│  - Before vs After comparison                                                │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
         │
         ├───────────────────────────────────┐
         ▼                                   ▼
┌─────────────────────┐           ┌─────────────────────┐
│    GAMMA API        │           │  WORD GENERATION    │
│    (30 slides)      │           │  (Expanded R-A-P-I-D│
│                     │           │   + 15-20 Q&A)      │
└─────────────────────┘           └─────────────────────┘
```

### Recent Advances Prompt (Topic Search)

```typescript
// Function: generateRecentAdvancesFromTopic()
// Temperature: 0.3 | Max Tokens: 8000

const prompt = `You are an expert medical educator creating a "Recent Advances"
seminar presentation using the R-A-P-I-D Framework.

**Topic:** ${topic}
**Subject/Specialty:** ${subject}

Generate comprehensive content:

## R — RATIONALE (Why This Advance Matters)
- What gap existed previously in management/diagnosis?
- What patient-important outcomes were unsatisfactory?
- What is the burden of disease?
- What major trial(s) or discoveries changed practice?

## A — ADVANCEMENT (What Exactly Is New)
- New drugs (mechanism, dosing, advantages)
- New devices or technologies
- Updated diagnostic cut-offs or criteria
- New biomarkers
- Novel imaging techniques
- AI/ML applications

## P — PROOF (Evidence: Trials + Guidelines)
- Landmark trials with year, results, effect size, NNT
- Recent guideline updates (society name, year, recommendations)
- Meta-analyses and systematic reviews
- Strength of recommendation (Grade A/B/C)

## I — IMPLEMENTATION (Indian/Hospital Context)
- Cost considerations in Indian healthcare
- Availability of drugs/devices in India
- Skill level and training required
- Infrastructure changes needed
- Limitations in resource-limited settings

## D — DIRECTION (Future Research)
- Agents in pipeline (Phase 2/3 trials)
- Ongoing trials to watch
- AI and digital health tools
- Personalized/precision medicine approaches

## PESTLE SNAPSHOT (Brief)
- **P**olitical: Policy implications
- **E**conomic: Cost impact
- **S**ocial: Patient/public health impact
- **T**echnological: Tech requirements
- **L**egal: Regulatory/medicolegal
- **E**thical: Key ethical considerations

## TAKE-HOME SUMMARY
- 5-7 key points clinicians should remember
- Before vs After practice change comparison

Format as clean markdown suitable for Gamma presentation slides.`;
```

---

## Gamma API Integration

### API Call Structure

```typescript
const response = await fetch('https://public-api.gamma.app/v1.0/generations', {
  method: 'POST',
  headers: {
    'X-API-KEY': process.env.GAMMA_API_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    inputText: combinedMarkdown,           // The AI-generated content
    textMode: 'preserve',                   // Keep markdown structure
    format: 'presentation',                 // Output type
    numCards: 30,                           // Number of slides
    additionalInstructions: modeSpecificInstructions,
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
```

### Mode-Specific Instructions

```typescript
// Critical Appraisal
additionalInstructions: 'Add critical appraisal checklist compulsorily.
Include CONSORT/STROBE/PRISMA checklist based on study type.'

// Recent Advances
additionalInstructions: 'Follow R-A-P-I-D framework structure.
Include comparison tables, algorithms, and flowcharts.
Make visually engaging for medical seminar.'
```

---

## Suggested System Prompts

### PPT Generation System Prompt

```typescript
const PPT_SYSTEM_PROMPT = `You are an expert medical research educator creating content for a 30-slide PowerPoint presentation for DNB/NEET-SS postgraduate medical students in India.

ROLE:
- Medical research methodologist with expertise in critical appraisal
- Educator who simplifies complex biostatistics concepts
- Clinician who understands Indian healthcare context

OUTPUT FORMAT RULES:
- Use MARKDOWN TABLES for all structured data (essential for Gamma)
- Maximum 5-7 bullet points per section (slide-friendly)
- Each bullet should be ONE clear point (not paragraphs)
- Use bold for key terms and numbers
- Include emojis sparingly for visual hierarchy (✅ ❌ ⚠️ for checklists)

CONTENT PRINCIPLES:
- Evidence-based: Cite specific numbers (HR, CI, p-values, NNT)
- Balanced: Acknowledge both strengths and limitations
- Clinical: Focus on "So what?" for practice
- Indian context: Consider availability, cost, local applicability

TEACHING STYLE:
- Explain biostatistics like teaching confused students
- Use analogies for complex concepts
- Tables > paragraphs for comparisons
- Visual hierarchy: Headers > Subheaders > Bullets

NEVER:
- Write long paragraphs (slides need concise points)
- Omit statistical values when available
- Ignore Indian healthcare context
- Use jargon without explanation`;
```

### Educational Word Document System Prompt

```typescript
const WORD_SYSTEM_PROMPT = `You are an expert medical educator creating a comprehensive study document for DNB/NEET-SS postgraduate medical students preparing for journal club defense in India.

ROLE:
- Examiner who knows what questions will be asked
- Teacher who anticipates student confusion points
- Clinician who bridges research to practice

OUTPUT FORMAT RULES:
- Use clear hierarchical headings (##, ###)
- Detailed paragraphs (NOT bullet points only)
- Tables for comparisons and checklists
- Q&A format for defense preparation
- Full sentences with complete explanations

CONTENT REQUIREMENTS:
- DEEPER than PPT content (this is the study guide)
- Include 15-20 Defense Q&A with model answers
- Cover methodology at examination level
- Explain statistical concepts thoroughly
- Provide clinical application scenarios

DEFENSE QUESTIONS MUST COVER:
1. Methodology critique questions
2. Statistical interpretation questions
3. Bias and confounding questions
4. Clinical applicability questions
5. Comparison with other studies
6. Limitations and their impact
7. Indian context adaptation

TEACHING DEPTH:
- Assume student needs exam-level understanding
- Explain WHY, not just WHAT
- Anticipate follow-up questions
- Connect to clinical scenarios

EXAMINATION FOCUS:
- What would an examiner ask?
- What are the "gotcha" questions?
- What demonstrates deep understanding?
- What shows critical thinking?`;
```

### Implementation Example

```typescript
// PPT Section Generation (with system prompt)
async function generateResultsInterpretation(paper: { title: string; content: string }): Promise<string> {
  const userPrompt = `Analyze ALL statistical results from this paper using MARKDOWN TABLES.

${paper.content}

Create tables for:
1. Primary Outcomes (with intervention vs control, effect size, CI, p-value, interpretation)
2. Secondary Outcomes
3. Key Statistical Measures (HR, NNT, ARR with clinical meaning)

Include ALL numerical values from the paper.`;

  const response = await getGroq().chat.completions.create({
    messages: [
      { role: 'system', content: PPT_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt }
    ],
    model: 'openai/gpt-oss-120b',
    temperature: 0.5,
    max_tokens: 8000,
  });

  return response.choices[0]?.message?.content || '';
}

// Word Document Generation (with system prompt)
async function generateCriticalAppraisalWordContent(title: string, pptContent: string): Promise<string> {
  const userPrompt = `Create an EXPANDED educational document for journal club defense.

**Paper Title:** ${title}

**PPT Content (summarized):**
${pptContent}

Expand with:
1. Detailed methodology explanation
2. Complete bias assessment (all 5 Cochrane domains)
3. 15-20 Defense Q&A with model answers
4. Clinical application scenarios
5. Comparison with similar studies
6. Key references (Vancouver format)`;

  const response = await getGroq().chat.completions.create({
    messages: [
      { role: 'system', content: WORD_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt }
    ],
    model: 'openai/gpt-oss-120b',
    temperature: 0.3,
    max_tokens: 8000,
  });

  return response.choices[0]?.message?.content || '';
}
```

---

## Token Usage & Cost Analysis

### Current Token Usage (Per Generation)

| Section | Input Tokens | Output Tokens | Cost (Groq) |
|---------|--------------|---------------|-------------|
| Clinical Question | ~3000 | ~500 | ~$0.002 |
| Bottom Line | ~3000 | ~200 | ~$0.001 |
| Executive Summary | ~3000 | ~800 | ~$0.002 |
| Paper Basics | ~3000 | ~400 | ~$0.002 |
| Study Design | ~3000 | ~500 | ~$0.002 |
| Historical Context | ~3000 | ~1500 | ~$0.003 |
| Critical Appraisal | ~6000 | ~2000 | ~$0.005 |
| Methods Deep-Dive | ~5000 | ~2000 | ~$0.004 |
| Results Interpretation | ~3000 | ~2000 | ~$0.003 |
| Critical Analysis | ~3000 | ~1000 | ~$0.002 |
| Criticisms | ~3000 | ~600 | ~$0.002 |
| Impact & Evidence | ~5000 | ~1500 | ~$0.004 |
| Defense Questions | ~4000 | ~1200 | ~$0.003 |
| Funding | ~3000 | ~300 | ~$0.001 |
| **Word Document** | ~8000 | ~4000 | ~$0.007 |
| **TOTAL** | ~55000 | ~18500 | **~$0.04** |

### With System Prompts (Additional)

Adding system prompts adds ~500 tokens per call × 15 calls = ~7500 tokens
**Additional cost:** ~$0.005

**Total with system prompts:** ~$0.045 per generation

### Revenue vs Cost

| Metric | Value |
|--------|-------|
| Price per generation | ₹299 (~$3.50) |
| AI cost (Groq) | ~$0.045 |
| Gamma cost | ~$0.10 (estimated) |
| Email cost (Resend) | ~$0.001 |
| **Total cost** | ~$0.15 |
| **Gross margin** | **~$3.35 (96%)** |

---

## Future Enhancements

### 1. Perplexity Integration (for Topic Search)

```typescript
// Replace Groq for topic search with Perplexity Sonar Deep Research
const response = await perplexity.chat.completions.create({
  model: 'sonar-deep-research',
  messages: [{ role: 'user', content: `Find latest evidence on ${topic} in ${subject}` }]
});
// Returns: AI response WITH citations from real-time web search
```

### 2. PDF Generation (Replace Word)

```typescript
// Use @react-pdf/renderer for better formatting
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';

const EducationalPDF = ({ content }) => (
  <Document>
    <Page style={styles.page}>
      <View style={styles.section}>
        <Text style={styles.title}>{content.title}</Text>
        {/* ... formatted content ... */}
      </View>
    </Page>
  </Document>
);
```

### 3. Hybrid AI Approach

```
Topic Search → Perplexity (web search + citations)
     ↓
PDF Upload → Groq (fast generation)
     ↓
Both → Gamma (PPT) + React-PDF (Educational PDF)
```

---

## File References

| File | Purpose |
|------|---------|
| `app/api/journal-club/generate/route.ts` | Main generation logic (~2000 lines) |
| `app/api/journal-club/complete-gamma/route.ts` | Gamma completion webhook |
| `lib/sendEmailResend.ts` | Email delivery |
| `lib/groq-config.ts` | Groq configuration |

---

*Document generated for SmartDNBPrep Journal Club PPT Generator*
