# Critical Appraisal: Perplexity + Groq Architecture Plan

## Scope
- **Critical Appraisal mode ONLY** (Recent Advances later)
- **PDF Upload input ONLY** (Paste and Topic Search later)
- **Output: PPT + Word** (keeping existing Word, not PDF)

## Detailed Architecture: PDF Upload Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 1: USER UPLOADS PDF                                                    │
│ Frontend: /journal-club page                                                │
│ Action: User selects PDF file + enters email                                │
│                                                                             │
│ IMMEDIATELY upload PDF to Supabase Storage:                                 │
│ Path: jc-uploads/{presentationId}/paper.pdf                                 │
│ (Memory uploads have failed - use persistent storage)                       │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 2: CREATE RAZORPAY ORDER                                               │
│ API: POST /api/journal-club/create-order                                    │
│ Action: Create jc_presentations row (status: pending_payment)               │
│ Store: pdf_storage_path in DB (reference to Supabase Storage)               │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 3: PAYMENT                                                             │
│ Frontend: Razorpay checkout modal                                           │
│ Webhook: POST /api/webhook/razorpay (payment.captured)                      │
│ Action: Update jc_presentations (payment_status: paid, status: processing)  │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 4: TRIGGER GENERATION                                                  │
│ API: POST /api/journal-club/generate                                        │
│ Input: presentationId, PDF file                                             │
│                                                                             │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │ 4a. DOWNLOAD PDF FROM SUPABASE & EXTRACT TEXT                          │ │
│ │ 1. Download PDF from Supabase Storage using pdf_storage_path           │ │
│ │ 2. Extract text using pdf-parse library                                │ │
│ │ Output: paperContent (string, ~5000-20000 chars)                        │ │
│ │ Store in: memory (passed to both AI calls)                              │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│                                    │                                        │
│              ┌─────────────────────┴─────────────────────┐                  │
│              │           PARALLEL EXECUTION              │                  │
│              ▼                                           ▼                  │
│ ┌────────────────────────────┐         ┌────────────────────────────────┐   │
│ │ 4b. PPT GENERATION (GROQ)  │         │ 4c. WORD GENERATION (PERPLEXITY)│  │
│ │                            │         │                                 │  │
│ │ 14 parallel Groq calls:    │         │ Single Perplexity call:         │  │
│ │ - clinicalQuestion         │         │ Model: sonar-deep-research      │  │
│ │ - bottomLine               │         │ Input: paperContent             │  │
│ │ - executiveSummary         │         │                                 │  │
│ │ - paperBasics              │         │ Prompt includes:                │  │
│ │ - studyDesign              │         │ - Full critical appraisal       │  │
│ │ - historicalContext        │         │ - Evidence verification         │  │
│ │ - criticalAppraisalChecklist│        │ - Related studies + citations   │  │
│ │ - methodsDeepDive          │         │ - 15-20 Defense Q&A             │  │
│ │ - resultsInterpretation    │         │                                 │  │
│ │ - criticalAnalysis         │         │ Output: Markdown with citations │  │
│ │ - criticisms               │         │ Time: ~60-180 seconds           │  │
│ │ - impactAndEvidence        │         │                                 │  │
│ │ - defenseQuestions         │         └────────────────┬────────────────┘  │
│ │ - funding                  │                          │                   │
│ │                            │                          │                   │
│ │ Output: Combined markdown  │                          │                   │
│ │ Time: ~5 seconds           │                          │                   │
│ └────────────┬───────────────┘                          │                   │
│              │                                          │                   │
│              ▼                                          │                   │
│ ┌────────────────────────────┐                          │                   │
│ │ 4d. GAMMA API CALL         │                          │                   │
│ │ Input: PPT markdown        │                          │                   │
│ │ Output: generation_id      │                          │                   │
│ │ Time: ~60-120 seconds      │                          │                   │
│ │ (async - returns quickly)  │                          │                   │
│ └────────────┬───────────────┘                          │                   │
│              │                                          │                   │
│              └──────────────────┬───────────────────────┘                   │
│                                 │                                           │
│                                 ▼                                           │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │ 4e. QUICK POLL (40 seconds)                                             │ │
│ │ Poll Gamma for completion every 5 seconds                               │ │
│ │ If done: Continue to step 5                                             │ │
│ │ If timeout: Store state, return 202, wait for webhook                   │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 5: GAMMA WEBHOOK (if needed)                                           │
│ API: POST /api/journal-club/complete-gamma                                  │
│ Trigger: Gamma calls back when PPT is ready                                 │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 6: WAIT FOR BOTH OUTPUTS                                               │
│                                                                             │
│ Need to wait for:                                                           │
│ ├── PPT from Gamma (pptx_url)                                               │
│ └── Word content from Perplexity (markdown)                                 │
│                                                                             │
│ When BOTH ready:                                                            │
│ ├── Generate Word doc using docx library                                    │
│ ├── Upload PPT to Supabase Storage                                          │
│ └── Upload Word to Supabase Storage                                         │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 7: UPLOAD TO SUPABASE STORAGE                                          │
│                                                                             │
│ Files:                                                                      │
│ ├── jc-outputs/{presentationId}/presentation.pptx (from Gamma URL)          │
│ └── jc-outputs/{presentationId}/educational.docx (from Perplexity)          │
│                                                                             │
│ Generate signed URLs (72hr expiry)                                          │
│ Schedule deletion after 72 hours (Supabase Edge Function or cron)           │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ STEP 8: SEND EMAIL                                                          │
│ API: Resend                                                                 │
│ To: user email                                                              │
│ BCC: owner                                                                  │
│ Content: Download links for PPT + Word                                      │
│          ⚠️ "Links expire in 72 hours - download promptly"                  │
│                                                                             │
│ Update DB: jc_presentations (status: completed, expires_at: +72hrs)         │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Data Flow Summary

| Step | Input | Output | Storage |
|------|-------|--------|---------|
| Upload | PDF file | pdf_storage_path | **Supabase Storage** |
| Extract | Supabase PDF | paperContent (string) | Memory |
| Groq | paperContent | PPT markdown | Memory |
| Perplexity | paperContent | Word markdown + citations | DB (word_content) |
| Gamma | PPT markdown | pptx_url | Gamma servers |
| Docx | Word markdown | .docx buffer | Memory |
| Upload | pptx + docx | signed URLs (72hr) | **Supabase Storage** |
| Email | URLs | - | Resend |
| Cleanup | expired files | deleted | Cron (72hr) |

## Why Word (not PDF)
1. Word generation already works - less development
2. Users can add notes while studying
3. Perplexity value is in **content quality**, not format

## AI Provider Assignment

| Output | AI Provider | Model | Time |
|--------|-------------|-------|------|
| PPT (30 slides) | Groq | openai/gpt-oss-120b | ~5 sec |
| Educational Word | Perplexity | sonar-deep-research | ~60-180 sec |

## Prompts
**To be refined separately** - Both PPT and Word prompts need refinement before implementation.

## Implementation Steps

### Step 1: Create Perplexity API Client
File: `lib/perplexity.ts`
```typescript
const PERPLEXITY_API_URL = 'https://api.perplexity.ai/chat/completions';

export async function generateWithPerplexity(
  paperContent: string
): Promise<{ content: string; citations: string[] }> {
  const response = await fetch(PERPLEXITY_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.PERPLEXITY_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'sonar-deep-research',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildPrompt(paperContent) },
      ],
    }),
  });
  // Parse response and extract citations
}
```

### Step 2: Modify generate/route.ts
```typescript
// After PDF extraction:
const paperContent = await extractPdfText(pdfFile);

// Start BOTH in parallel (non-blocking)
const perplexityPromise = generateWithPerplexity(paperContent);
const pptMarkdown = await generatePPTContent(paperContent); // 14 Groq calls
const gammaResult = await callGammaAPI(pptMarkdown);

// Store Perplexity promise result in DB while polling Gamma
```

### Step 3: Add DB Columns
```sql
ALTER TABLE jc_presentations ADD COLUMN word_content TEXT;
ALTER TABLE jc_presentations ADD COLUMN word_status TEXT DEFAULT 'pending';
ALTER TABLE jc_presentations ADD COLUMN pdf_storage_path TEXT;
ALTER TABLE jc_presentations ADD COLUMN ppt_storage_path TEXT;
ALTER TABLE jc_presentations ADD COLUMN word_storage_path TEXT;
ALTER TABLE jc_presentations ADD COLUMN expires_at TIMESTAMPTZ;
-- expires_at = created_at + 72 hours
```

### Step 4: Update complete-gamma Webhook
When Gamma completes, check if Perplexity is done:
- If both ready: Generate Word doc, upload both to Supabase Storage, send email
- If Perplexity pending: Wait (check in subsequent poll)

### Step 5: Create Cleanup Cron (72hr expiry)
Options:
- **Supabase Edge Function** with pg_cron
- **External cron** (e.g., Render cron job)

```sql
-- Delete expired files
DELETE FROM storage.objects
WHERE bucket_id = 'jc-outputs'
AND created_at < NOW() - INTERVAL '72 hours';

-- Update presentation status
UPDATE jc_presentations
SET status = 'expired'
WHERE expires_at < NOW() AND status = 'completed';
```

## Cost Analysis

| Component | Cost per Request |
|-----------|------------------|
| Groq (14 calls) | ~$0.01-0.02 |
| Perplexity Deep Research | ~$0.10-0.15 |
| Gamma API | ~$0.08 |
| **Total** | **~$0.20-0.25** |

Increase: $0.10 → $0.20-0.25 (2x cost, but Word quality significantly improved)

## Files to Modify

1. `lib/perplexity.ts` - NEW: Perplexity API client
2. `lib/supabaseStorage.ts` - NEW: Supabase Storage upload/download helpers
3. `app/api/journal-club/create-order/route.ts` - Upload PDF to Supabase on order creation
4. `app/api/journal-club/generate/route.ts` - Download PDF from Supabase, add Perplexity call
5. `app/api/journal-club/complete-gamma/route.ts` - Upload outputs to Supabase, 72hr expiry
6. `lib/sendEmailResend.ts` - Update email to mention 72hr expiry
7. Supabase DB: Add columns (word_content, word_status, storage paths, expires_at)
8. Supabase Storage: Create buckets (jc-uploads, jc-outputs)
9. Cleanup cron: Supabase Edge Function or Render cron job

## Prerequisites
- **Perplexity API key**: Sign up at https://www.perplexity.ai/settings/api
  - Pro plan needed for `sonar-deep-research` model
  - ~$0.10-0.15 per request

## User Decisions (Confirmed)
1. **API Key**: Need to get Perplexity API key first
2. **Delivery**: Single email with both PPT + Word (wait for both)
3. **Output Format**: Word (not PDF) - easier, users can add notes
4. **Style**: Textbook format - structured sections with explanations
