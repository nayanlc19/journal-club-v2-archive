import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { findWorkingConfig } from '@/lib/self-healing-apis';
import { fetchPdfForDoi } from '@/lib/journal-club/pdf-fetcher';

// Minimum content thresholds
const MIN_WORDS_FOR_FULL_PAPER = 1500; // Full papers typically have 3000+ words
const MIN_WORDS_FOR_ABSTRACT = 100;    // Abstracts have 150-300 words

interface ValidationResult {
  valid: boolean;
  error?: string;
  preview?: {
    title: string;
    wordCount: number;
    pageCount?: number;
    contentType: 'full_paper' | 'abstract_only' | 'insufficient';
    warning?: string;
    cachedPdfUrl?: string; // URL to cached PDF in Supabase (avoid re-fetching)
    pdfSource?: string;    // Where the PDF was fetched from
  };
  systemCheck?: {
    groq: boolean;
    gamma: boolean;
    email: boolean;
    allGreen: boolean;
  };
}

// Extract text from PDF for validation
async function extractPdfTextForValidation(url: string): Promise<{ text: string; pageCount: number }> {
  console.log(`[Validate] Downloading PDF from: ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download PDF: ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const pdfBuffer = Buffer.from(arrayBuffer);
  console.log(`[Validate] Downloaded ${pdfBuffer.length} bytes`);

  // Dynamic import to avoid build-time issues
  const pdf = (await import('pdf-parse')).default;
  const data = await pdf(pdfBuffer);

  return {
    text: data.text,
    pageCount: data.numpages,
  };
}

// Cache PDF to Supabase to avoid re-fetching during generation
async function cachePdfToSupabase(
  supabase: Awaited<ReturnType<typeof createClient>>,
  pdfBuffer: Buffer,
  doi: string
): Promise<string | null> {
  try {
    // Generate a unique filename based on DOI
    const safeDoi = doi.replace(/[^a-zA-Z0-9]/g, '_');
    const fileName = `cached-pdfs/${safeDoi}_${Date.now()}.pdf`;

    const { data, error } = await supabase.storage
      .from('journal-club-files')
      .upload(fileName, pdfBuffer, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (error) {
      console.error('[Validate] PDF cache upload error:', error);
      return null;
    }

    // Create a signed URL valid for 2 hours (enough for validation + generation)
    const { data: urlData } = await supabase.storage
      .from('journal-club-files')
      .createSignedUrl(data.path, 60 * 60 * 2); // 2 hours

    console.log(`[Validate] PDF cached to Supabase: ${fileName}`);
    return urlData?.signedUrl || null;
  } catch (err) {
    console.error('[Validate] PDF cache error:', err);
    return null;
  }
}

// Pre-flight system check
async function checkSystems(): Promise<{ groq: boolean; gamma: boolean; email: boolean; allGreen: boolean }> {
  const results = { groq: false, gamma: false, email: false, allGreen: false };

  // Check Groq API
  try {
    if (process.env.GROQ_API_KEY) {
      const Groq = (await import('groq-sdk')).default;
      const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
      // Quick model list call to verify API key works
      await groq.models.list();
      results.groq = true;
      console.log('[SystemCheck] Groq API: OK');
    }
  } catch (err) {
    console.error('[SystemCheck] Groq API failed:', err);
  }

  // Check Gamma API using self-healing library
  try {
    const gammaConfig = await findWorkingConfig('gamma');
    results.gamma = gammaConfig !== null;
    console.log(`[SystemCheck] Gamma API: ${results.gamma ? 'OK' : 'FAILED'}`);
  } catch (err) {
    console.error('[SystemCheck] Gamma API failed:', err);
    // Fail open if key exists
    results.gamma = !!process.env.GAMMA_API_KEY;
  }

  // Check Email (Gmail OAuth)
  try {
    if (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN) {
      // Just check if credentials exist - actual email test is too expensive
      results.email = true;
      console.log('[SystemCheck] Email credentials: OK');
    }
  } catch (err) {
    console.error('[SystemCheck] Email check failed:', err);
  }

  results.allGreen = results.groq && results.gamma && results.email;
  return results;
}

// Extract title from PDF text (first meaningful line)
function extractTitleFromText(text: string): string {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 10 && l.length < 300);
  // Skip common header patterns
  for (const line of lines.slice(0, 10)) {
    if (!/^(page|copyright|doi:|http|www\.|abstract|introduction|methods|results)/i.test(line)) {
      return line.substring(0, 150);
    }
  }
  return 'Untitled Document';
}

export async function POST(request: NextRequest) {
  try {
    // Auth check
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ valid: false, error: 'Please sign in to validate content' }, { status: 401 });
    }

    const body = await request.json();
    const { type, pdfUrl, doi, url, extractedContent, title: urlTitle, wordCount: urlWordCount, runSystemCheck } = body;

    const result: ValidationResult = { valid: false };

    // Run system check if requested
    if (runSystemCheck) {
      result.systemCheck = await checkSystems();
      if (!result.systemCheck.allGreen) {
        const failedSystems = [];
        if (!result.systemCheck.groq) failedSystems.push('AI Generation');
        if (!result.systemCheck.gamma) failedSystems.push('Presentation Creator');
        if (!result.systemCheck.email) failedSystems.push('Email Delivery');
        result.error = `System temporarily unavailable: ${failedSystems.join(', ')}. Please try again later.`;
        return NextResponse.json(result);
      }
    }

    // Validate PDF
    if (type === 'pdf' && pdfUrl) {
      try {
        const { text, pageCount } = await extractPdfTextForValidation(pdfUrl);
        const wordCount = text.split(/\s+/).filter(w => w.length > 0).length;
        const title = extractTitleFromText(text);

        let contentType: 'full_paper' | 'abstract_only' | 'insufficient';
        let warning: string | undefined;

        if (wordCount >= MIN_WORDS_FOR_FULL_PAPER) {
          contentType = 'full_paper';
        } else if (wordCount >= MIN_WORDS_FOR_ABSTRACT) {
          contentType = 'abstract_only';
          warning = `This PDF contains only ${wordCount} words (likely just abstract). For best results, upload the full paper PDF.`;
        } else {
          contentType = 'insufficient';
          result.error = `PDF has insufficient content (${wordCount} words). Please upload a complete research paper PDF.`;
          return NextResponse.json(result);
        }

        result.valid = true;
        result.preview = {
          title,
          wordCount,
          pageCount,
          contentType,
          warning,
        };

        console.log(`[Validate] PDF valid: ${wordCount} words, ${pageCount} pages, type: ${contentType}`);
        return NextResponse.json(result);

      } catch (err) {
        console.error('[Validate] PDF extraction failed:', err);
        result.error = 'Could not read PDF. The file may be corrupted or password-protected.';
        return NextResponse.json(result);
      }
    }

    // Validate URL - content already extracted during search
    if (type === 'url' && url) {
      try {
        // If we already have extracted content from the search step, use it
        if (extractedContent && urlWordCount && urlWordCount >= MIN_WORDS_FOR_FULL_PAPER) {
          result.valid = true;
          result.preview = {
            title: urlTitle || 'Article from URL',
            wordCount: urlWordCount,
            contentType: 'full_paper',
          };
          console.log(`[Validate] URL valid (pre-extracted): ${urlWordCount} words`);
          return NextResponse.json(result);
        }

        // Otherwise, fetch and validate the URL content
        const { fetchFromUrl, extractArticleFromHtml } = await import('@/lib/journal-club/pdf-fetcher');
        const fetchResult = await fetchFromUrl(url);

        if (!fetchResult.success) {
          result.error = fetchResult.error || 'Could not fetch content from URL';
          return NextResponse.json(result);
        }

        let text = '';
        if (fetchResult.htmlContent) {
          text = extractArticleFromHtml(fetchResult.htmlContent);
        } else if (fetchResult.pdfBuffer) {
          const pdf = (await import('pdf-parse')).default;
          const data = await pdf(fetchResult.pdfBuffer);
          text = data.text;
        }

        const wordCount = text.split(/\s+/).filter(w => w.length > 0).length;

        let contentType: 'full_paper' | 'abstract_only' | 'insufficient';
        let warning: string | undefined;

        if (wordCount >= MIN_WORDS_FOR_FULL_PAPER) {
          contentType = 'full_paper';
        } else if (wordCount >= MIN_WORDS_FOR_ABSTRACT) {
          contentType = 'abstract_only';
          warning = `This URL contains only ${wordCount} words. For best results, upload the full paper PDF.`;
        } else {
          contentType = 'insufficient';
          result.error = `URL has insufficient content (${wordCount} words). Please upload the PDF directly.`;
          return NextResponse.json(result);
        }

        result.valid = true;
        result.preview = {
          title: urlTitle || 'Article from URL',
          wordCount,
          contentType,
          warning,
        };

        console.log(`[Validate] URL valid: ${wordCount} words, type: ${contentType}`);
        return NextResponse.json(result);

      } catch (err) {
        console.error('[Validate] URL validation failed:', err);
        result.error = 'Could not validate URL content. Please upload the PDF directly.';
        return NextResponse.json(result);
      }
    }

    // Validate DOI - actually try to fetch the PDF
    if (type === 'doi' && doi) {
      try {
        // First get metadata from CrossRef
        const metaRes = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
        if (!metaRes.ok) {
          result.error = 'DOI not found. Please check the DOI and try again.';
          return NextResponse.json(result);
        }

        const metaData = await metaRes.json();
        const work = metaData.message;
        const title = work.title?.[0] || 'Unknown Title';

        // Now actually try to fetch the PDF using our enhanced fetcher
        console.log(`[Validate] Attempting PDF fetch for DOI: ${doi}`);
        const pdfResult = await fetchPdfForDoi(doi);

        if (pdfResult.success && pdfResult.pdfBuffer) {
          // We got the PDF! Extract text to validate content
          const pdf = (await import('pdf-parse')).default;
          const pdfData = await pdf(pdfResult.pdfBuffer);
          const wordCount = pdfData.text.split(/\s+/).filter((w: string) => w.length > 0).length;

          let contentType: 'full_paper' | 'abstract_only' | 'insufficient';
          let warning: string | undefined;

          if (wordCount >= MIN_WORDS_FOR_FULL_PAPER) {
            contentType = 'full_paper';
            console.log(`[Validate] ✅ PDF found via ${pdfResult.source}: ${wordCount} words`);
          } else if (wordCount >= MIN_WORDS_FOR_ABSTRACT) {
            contentType = 'abstract_only';
            warning = `PDF contains only ${wordCount} words (likely abstract/summary). Results may be limited.`;
            console.log(`[Validate] ⚠️ PDF found but limited content: ${wordCount} words`);
          } else {
            contentType = 'insufficient';
            result.error = `PDF has insufficient content (${wordCount} words). Please upload a complete research paper.`;
            return NextResponse.json(result);
          }

          // Cache PDF to Supabase so generate doesn't need to re-fetch
          const cachedPdfUrl = await cachePdfToSupabase(supabase, pdfResult.pdfBuffer, doi);

          result.valid = true;
          result.preview = {
            title,
            wordCount,
            pageCount: pdfData.numpages,
            contentType,
            warning,
            cachedPdfUrl: cachedPdfUrl || undefined,
            pdfSource: pdfResult.source,
          };

          return NextResponse.json(result);
        }

        // PDF fetch failed - check if we have HTML content at least
        if (pdfResult.htmlContent && pdfResult.htmlContent.length > 2000) {
          const wordCount = pdfResult.htmlContent.split(/\s+/).filter((w: string) => w.length > 0).length;
          console.log(`[Validate] HTML content available: ${wordCount} words from ${pdfResult.source}`);

          result.valid = true;
          result.preview = {
            title,
            wordCount,
            contentType: wordCount >= MIN_WORDS_FOR_FULL_PAPER ? 'full_paper' : 'abstract_only',
            warning: 'Full PDF not available. Using HTML content from publisher page.',
          };

          return NextResponse.json(result);
        }

        // No PDF or HTML - fallback to metadata only with clearer message
        console.log(`[Validate] ❌ PDF fetch failed: ${pdfResult.error}`);
        result.valid = true;
        result.preview = {
          title,
          wordCount: 0,
          contentType: work.abstract ? 'abstract_only' : 'insufficient',
          warning: `Could not access full paper (${pdfResult.error}). Will use available metadata. For best results, upload the PDF directly.`,
        };

        return NextResponse.json(result);

      } catch (err) {
        console.error('[Validate] DOI validation failed:', err);
        result.error = 'Could not validate DOI. Please try uploading the PDF instead.';
        return NextResponse.json(result);
      }
    }

    // Validate topic (for recent advances)
    if (type === 'topic') {
      const { topic, subject } = body;
      if (!topic || topic.trim().length < 10) {
        result.error = 'Please enter a more specific topic (at least 10 characters).';
        return NextResponse.json(result);
      }
      if (!subject || subject.trim().length < 3) {
        result.error = 'Please enter a valid subject/specialty.';
        return NextResponse.json(result);
      }

      result.valid = true;
      result.preview = {
        title: topic,
        wordCount: 0,
        contentType: 'full_paper', // Topics are always valid for generation
      };

      return NextResponse.json(result);
    }

    result.error = 'Invalid validation request';
    return NextResponse.json(result);

  } catch (error) {
    console.error('[Validate] Error:', error);
    return NextResponse.json(
      { valid: false, error: 'Validation failed. Please try again.' },
      { status: 500 }
    );
  }
}
