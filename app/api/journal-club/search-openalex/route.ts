import { NextRequest, NextResponse } from 'next/server';
import { fetchFromUrl, extractArticleFromHtml } from '@/lib/journal-club/pdf-fetcher';
import { searchPubMedByDOI, searchPubMedByTitle, pubmedToStandardPaper } from '@/lib/journal-club/pubmed-api';
import { getCrossrefByDOI, searchCrossrefByTitle, crossrefToStandardPaper } from '@/lib/journal-club/crossref-api';
import { searchSemanticScholarByDOI, searchSemanticScholarByTitle, semanticScholarToStandardPaper } from '@/lib/journal-club/semantic-scholar-api';
import { searchEuropePMCByDOI, searchEuropePMCByTitle, europePMCToStandardPaper } from '@/lib/journal-club/europe-pmc-api';
import { lookupUnpaywall, unpaywallToStandardPaper } from '@/lib/journal-club/unpaywall-api';

// Indian journal DOI prefixes that often need fallback
const INDIAN_JOURNAL_DOI_PREFIXES = [
  '10.4103/', // Wolters Kluwer / Medknow
  '10.4103/japi', // JAPI
  '10.4103/ijmr', // IJMR
  '10.4103/ijo', // Indian J Ophthalmology
  '10.4103/indianjpsychiatry', // Indian J Psychiatry
  '10.4103/lungindia', // Lung India
  '10.4103/aian', // AIAN
  '10.1007/s12262', // Indian J Surgery
  '10.1007/s13312', // Indian Pediatrics
  '10.1007/s12098', // Indian J Pediatrics
  '10.1007/s13224', // JOGI
  '10.1007/s12070', // IJOHNS
  '10.1007/s12664', // Indian J Gastroenterology
  '10.1016/j.ihj', // Indian Heart Journal
];

function isIndianJournalDOI(doi: string): boolean {
  return INDIAN_JOURNAL_DOI_PREFIXES.some(prefix => doi.toLowerCase().startsWith(prefix.toLowerCase()));
}

interface OpenAlexWork {
  id: string;
  doi?: string;
  title: string;
  publication_year?: number;
  authorships: Array<{
    author: {
      display_name: string;
    };
  }>;
  primary_location?: {
    source?: {
      display_name?: string;
    };
  };
  abstract_inverted_index?: Record<string, number[]>;
  open_access?: {
    is_oa: boolean;
    oa_status: string;
    oa_url?: string;
  };
  best_oa_location?: {
    pdf_url?: string;
    landing_page_url?: string;
  };
}

// Function to reconstruct abstract from inverted index
function reconstructAbstract(invertedIndex: Record<string, number[]>): string {
  const words: Array<{ word: string; position: number }> = [];

  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const position of positions) {
      words.push({ word, position });
    }
  }

  words.sort((a, b) => a.position - b.position);
  return words.map(w => w.word).join(' ');
}

// Calculate title similarity score (0-100)
function calculateTitleSimilarity(searchTitle: string, foundTitle: string): number {
  const normalize = (s: string) => s.toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const searchNorm = normalize(searchTitle);
  const foundNorm = normalize(foundTitle);

  // Exact match
  if (searchNorm === foundNorm) return 100;

  // Word-based similarity
  const searchWords = new Set(searchNorm.split(' ').filter(w => w.length > 2));
  const foundWords = new Set(foundNorm.split(' ').filter(w => w.length > 2));

  if (searchWords.size === 0) return 0;

  let matches = 0;
  for (const word of searchWords) {
    if (foundWords.has(word)) matches++;
  }

  return Math.round((matches / searchWords.size) * 100);
}

export async function POST(request: NextRequest) {
  try {
    const { doi, title, url } = await request.json();

    if (!doi && !title && !url) {
      return NextResponse.json(
        { error: 'DOI, title, or URL is required' },
        { status: 400 }
      );
    }

    // Handle direct URL - fetch and extract content
    if (url) {
      console.log(`[OpenAlex Search] Fetching direct URL: ${url}`);
      try {
        const result = await fetchFromUrl(url);

        if (!result.success) {
          return NextResponse.json({
            success: false,
            error: result.error || 'Could not fetch content from URL',
          });
        }

        // Extract text from HTML content or PDF
        let articleText = '';
        let extractedTitle = 'Article from URL';

        if (result.htmlContent) {
          articleText = extractArticleFromHtml(result.htmlContent);

          // Try to extract title from the content
          const titleMatch = articleText.match(/^#\s*(.+?)$/m) ||
                            articleText.match(/^(.{10,100}?)[\n\r]/);
          if (titleMatch) {
            extractedTitle = titleMatch[1].replace(/^#\s*/, '').trim();
          }
        } else if (result.pdfBuffer) {
          // If we got a PDF, we need to extract text from it
          try {
            const pdf = (await import('pdf-parse')).default;
            const data = await pdf(result.pdfBuffer);
            articleText = data.text;
            const lines = articleText.split('\n').filter(l => l.trim().length > 10);
            if (lines.length > 0) {
              extractedTitle = lines[0].substring(0, 200);
            }
          } catch (pdfErr) {
            console.error('[OpenAlex Search] PDF parse error:', pdfErr);
          }
        }

        const wordCount = articleText.split(/\s+/).filter(w => w.length > 0).length;

        if (wordCount < 500) {
          return NextResponse.json({
            success: false,
            error: `Could not extract sufficient content from URL (${wordCount} words). Please upload the PDF directly.`,
          });
        }

        console.log(`[OpenAlex Search] Extracted ${wordCount} words from URL`);

        // Return as a paper object with URL as source
        const paper = {
          id: `url:${url}`,
          doi: undefined,
          title: extractedTitle,
          authors: [],
          year: new Date().getFullYear(),
          journal: new URL(url).hostname,
          abstract: articleText.substring(0, 500) + '...',
          openAccess: {
            isOA: true,
            oaStatus: 'direct_url',
            oaUrl: url,
          },
          pdfUrl: undefined, // PDF URL not available for direct URL fetch
          landingPageUrl: url,
          directUrlContent: articleText, // Pass the extracted content
          wordCount: wordCount,
        };

        return NextResponse.json({
          success: true,
          paper,
          message: `Extracted ${wordCount} words from URL`,
        });
      } catch (err) {
        console.error('[OpenAlex Search] URL fetch error:', err);
        return NextResponse.json({
          success: false,
          error: 'Failed to fetch content from URL. Please upload the PDF directly.',
        });
      }
    }

    let searchUrl: string;
    let searchType: string;

    if (doi) {
      console.log(`[OpenAlex Search] Searching for DOI: ${doi}`);
      searchUrl = `https://api.openalex.org/works/https://doi.org/${doi}`;
      searchType = 'DOI';
    } else {
      console.log(`[OpenAlex Search] Searching for title: ${title}`);
      // Search by title - return top result
      searchUrl = `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per-page=1`;
      searchType = 'title';
    }

    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'SmartDNBPrep Journal Club (mailto:nayanlc19@gmail.com)',
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        // OpenAlex not found - try fallbacks for Indian journals or any DOI
        console.log(`[OpenAlex Search] Not found in OpenAlex, trying fallbacks...`);

        // Try PubMed fallback
        if (doi) {
          console.log(`[Fallback] Trying PubMed for DOI: ${doi}`);
          const pubmedResult = await searchPubMedByDOI(doi);
          if (pubmedResult) {
            const paper = pubmedToStandardPaper(pubmedResult);
            return NextResponse.json({
              success: true,
              paper,
              message: paper.pdfUrl
                ? 'Paper found via PubMed with PDF'
                : 'Paper found via PubMed (no direct PDF)',
              source: 'pubmed',
              searchedBy: 'doi',
            });
          }

          // Try Crossref fallback
          console.log(`[Fallback] Trying Crossref for DOI: ${doi}`);
          const crossrefResult = await getCrossrefByDOI(doi);
          if (crossrefResult) {
            const paper = crossrefToStandardPaper(crossrefResult);
            return NextResponse.json({
              success: true,
              paper,
              message: paper.pdfUrl
                ? 'Paper found via Crossref with PDF'
                : 'Paper found via Crossref (no direct PDF)',
              source: 'crossref',
              searchedBy: 'doi',
            });
          }

          // Try Semantic Scholar fallback
          console.log(`[Fallback] Trying Semantic Scholar for DOI: ${doi}`);
          const s2Result = await searchSemanticScholarByDOI(doi);
          if (s2Result) {
            const paper = semanticScholarToStandardPaper(s2Result);
            return NextResponse.json({
              success: true,
              paper,
              message: paper.pdfUrl
                ? 'Paper found via Semantic Scholar with PDF'
                : 'Paper found via Semantic Scholar (no direct PDF)',
              source: 'semantic_scholar',
              searchedBy: 'doi',
            });
          }

          // Try Europe PMC fallback
          console.log(`[Fallback] Trying Europe PMC for DOI: ${doi}`);
          const epmcResult = await searchEuropePMCByDOI(doi);
          if (epmcResult) {
            const paper = europePMCToStandardPaper(epmcResult);
            return NextResponse.json({
              success: true,
              paper,
              message: paper.pdfUrl
                ? 'Paper found via Europe PMC with PDF'
                : 'Paper found via Europe PMC (no direct PDF)',
              source: 'europe_pmc',
              searchedBy: 'doi',
            });
          }

          // Try Unpaywall as last resort (good for OA info)
          console.log(`[Fallback] Trying Unpaywall for DOI: ${doi}`);
          const upwResult = await lookupUnpaywall(doi);
          if (upwResult && upwResult.title) {
            const paper = unpaywallToStandardPaper(upwResult);
            return NextResponse.json({
              success: true,
              paper,
              message: paper.pdfUrl
                ? 'Paper found via Unpaywall with PDF'
                : 'Paper found via Unpaywall (metadata only)',
              source: 'unpaywall',
              searchedBy: 'doi',
            });
          }
        } else if (title) {
          // Title search fallbacks
          console.log(`[Fallback] Trying PubMed title search`);
          const pubmedResult = await searchPubMedByTitle(title);
          if (pubmedResult) {
            const paper = pubmedToStandardPaper(pubmedResult);
            return NextResponse.json({
              success: true,
              paper,
              message: 'Paper found via PubMed title search',
              source: 'pubmed',
              searchedBy: 'title',
            });
          }

          console.log(`[Fallback] Trying Crossref title search`);
          const crossrefResult = await searchCrossrefByTitle(title);
          if (crossrefResult) {
            const paper = crossrefToStandardPaper(crossrefResult);
            return NextResponse.json({
              success: true,
              paper,
              message: 'Paper found via Crossref title search',
              source: 'crossref',
              searchedBy: 'title',
            });
          }

          // Try Semantic Scholar title search
          console.log(`[Fallback] Trying Semantic Scholar title search`);
          const s2Result = await searchSemanticScholarByTitle(title);
          if (s2Result) {
            const paper = semanticScholarToStandardPaper(s2Result);
            return NextResponse.json({
              success: true,
              paper,
              message: 'Paper found via Semantic Scholar title search',
              source: 'semantic_scholar',
              searchedBy: 'title',
            });
          }

          // Try Europe PMC title search
          console.log(`[Fallback] Trying Europe PMC title search`);
          const epmcResult = await searchEuropePMCByTitle(title);
          if (epmcResult) {
            const paper = europePMCToStandardPaper(epmcResult);
            return NextResponse.json({
              success: true,
              paper,
              message: 'Paper found via Europe PMC title search',
              source: 'europe_pmc',
              searchedBy: 'title',
            });
          }
        }

        // All fallbacks failed
        const isIndian = doi && isIndianJournalDOI(doi);
        return NextResponse.json({
          success: false,
          error: `Paper not found in OpenAlex, PubMed, Crossref, Semantic Scholar, Europe PMC, or Unpaywall`,
          isIndianJournal: isIndian,
          suggestion: isIndian
            ? 'This appears to be an Indian journal. Try uploading the PDF directly for best results.'
            : 'Try uploading the PDF directly if you have access to the full text.',
          papers: [],
        });
      }
      throw new Error(`OpenAlex API error: ${response.statusText}`);
    }

    const responseData = await response.json();

    // Handle different response formats
    let work: OpenAlexWork;
    let titleMatchScore: number | undefined;
    let titleMatchWarning: string | undefined;

    if (title) {
      // Title search returns {results: [...]}
      if (!responseData.results || responseData.results.length === 0) {
        // OpenAlex returned no results - try fallbacks
        console.log(`[OpenAlex Search] No title results, trying fallbacks...`);

        const pubmedResult = await searchPubMedByTitle(title);
        if (pubmedResult) {
          const paper = pubmedToStandardPaper(pubmedResult);
          return NextResponse.json({
            success: true,
            paper,
            message: 'Paper found via PubMed title search',
            source: 'pubmed',
            searchedBy: 'title',
          });
        }

        const crossrefResult = await searchCrossrefByTitle(title);
        if (crossrefResult) {
          const paper = crossrefToStandardPaper(crossrefResult);
          return NextResponse.json({
            success: true,
            paper,
            message: 'Paper found via Crossref title search',
            source: 'crossref',
            searchedBy: 'title',
          });
        }

        // Try Semantic Scholar title search
        const s2Result = await searchSemanticScholarByTitle(title);
        if (s2Result) {
          const paper = semanticScholarToStandardPaper(s2Result);
          return NextResponse.json({
            success: true,
            paper,
            message: 'Paper found via Semantic Scholar title search',
            source: 'semantic_scholar',
            searchedBy: 'title',
          });
        }

        // Try Europe PMC title search
        const epmcResult = await searchEuropePMCByTitle(title);
        if (epmcResult) {
          const paper = europePMCToStandardPaper(epmcResult);
          return NextResponse.json({
            success: true,
            paper,
            message: 'Paper found via Europe PMC title search',
            source: 'europe_pmc',
            searchedBy: 'title',
          });
        }

        return NextResponse.json({
          success: false,
          error: 'No papers found matching that title in OpenAlex, PubMed, Crossref, Semantic Scholar, or Europe PMC',
          suggestion: 'Try uploading the PDF directly if you have access to the full text.',
        });
      }
      work = responseData.results[0];

      // Calculate title match score for title searches
      titleMatchScore = calculateTitleSimilarity(title, work.title);
      console.log(`[OpenAlex Search] Title match score: ${titleMatchScore}%`);

      // Warn if low match score
      if (titleMatchScore < 70) {
        titleMatchWarning = `⚠️ Low match confidence (${titleMatchScore}%). The found paper may be different from what you searched. Please verify the title before proceeding.`;
      } else if (titleMatchScore < 90) {
        titleMatchWarning = `Note: Match confidence is ${titleMatchScore}%. Please verify this is the correct paper.`;
      }
    } else {
      // DOI search returns the work directly
      work = responseData;
      titleMatchScore = 100; // DOI search is exact
    }

    // Extract abstract
    let abstract = '';
    if (work.abstract_inverted_index) {
      abstract = reconstructAbstract(work.abstract_inverted_index);
    }

    // Format the paper
    const paper = {
      id: work.id,
      doi: work.doi?.replace('https://doi.org/', ''),
      title: work.title,
      authors: work.authorships.slice(0, 10).map(a => a.author.display_name),
      year: work.publication_year,
      journal: work.primary_location?.source?.display_name || 'Unknown Journal',
      abstract: abstract || 'No abstract available',
      openAccess: {
        isOA: work.open_access?.is_oa || false,
        oaStatus: work.open_access?.oa_status || 'closed',
        oaUrl: work.open_access?.oa_url,
      },
      pdfUrl: work.best_oa_location?.pdf_url,
      landingPageUrl: work.best_oa_location?.landing_page_url,
    };

    console.log(`[OpenAlex Search] Found paper: ${paper.title}`);
    console.log(`[OpenAlex Search] Open Access: ${paper.openAccess.isOA} (${paper.openAccess.oaStatus})`);
    console.log(`[OpenAlex Search] PDF URL: ${paper.pdfUrl || 'Not available'}`);

    return NextResponse.json({
      success: true,
      paper,
      message: paper.pdfUrl
        ? 'Paper found with open access PDF'
        : 'Paper found but no open access PDF available',
      // Include match info for title searches
      titleMatchScore,
      titleMatchWarning,
      searchedBy: doi ? 'doi' : 'title',
    });

  } catch (error) {
    console.error('[OpenAlex Search] Error:', error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to search OpenAlex',
        success: false,
      },
      { status: 500 }
    );
  }
}
