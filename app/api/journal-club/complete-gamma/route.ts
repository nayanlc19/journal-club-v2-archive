import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, BorderStyle, Table, TableRow, TableCell, WidthType, VerticalAlign } from 'docx';
import { sendDownloadEmailResend, sendPptStatusNotificationResend } from '@/lib/sendEmailResend';
import Groq from 'groq-sdk';

// Lazy init to avoid build-time errors
let groq: Groq | null = null;
function getGroq() {
  if (!groq) {
    groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  }
  return groq;
}

// Poll Gamma until completion (called from background, has full 5 min to complete)
async function pollGammaUntilDone(generationId: string): Promise<{ url: string } | null> {
  const apiKey = process.env.GAMMA_API_KEY;
  if (!apiKey) return null;

  // Poll for up to 5 minutes (150 × 2s)
  for (let i = 0; i < 150; i++) {
    await new Promise(r => setTimeout(r, 2000));

    try {
      const statusRes = await fetch(`https://public-api.gamma.app/v1.0/generations/${generationId}`, {
        headers: { 'X-API-KEY': apiKey },
      });

      if (!statusRes.ok) continue;

      const status = await statusRes.json();
      if (status.status === 'completed' && (status.exportUrl || status.gammaUrl)) {
        const pptxUrl = status.exportUrl || status.gammaUrl;
        console.log(`[Gamma Complete] Finished: ${pptxUrl}`);
        return { url: pptxUrl };
      } else if (status.status === 'failed') {
        console.error('[Gamma Complete] Generation failed:', status.error);
        return null;
      }
    } catch (err) {
      console.error('[Gamma Complete] Poll error:', err);
    }
  }

  console.error('[Gamma Complete] Timed out after 5 minutes');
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

// Helper function to parse markdown table into rows
function parseMarkdownTable(lines: string[], startIndex: number): { table: Table | null; endIndex: number } {
  const tableLines: string[] = [];
  let i = startIndex;

  while (i < lines.length && lines[i].trim().startsWith('|')) {
    tableLines.push(lines[i].trim());
    i++;
  }

  if (tableLines.length < 2) {
    return { table: null, endIndex: startIndex };
  }

  const rows: string[][] = [];
  for (const line of tableLines) {
    if (/^\|[\s-:|]+\|$/.test(line)) continue;

    const cells = line
      .split('|')
      .filter((cell, idx, arr) => idx > 0 && idx < arr.length - 1)
      .map(cell => cell.trim());

    if (cells.length > 0) {
      rows.push(cells);
    }
  }

  if (rows.length === 0) {
    return { table: null, endIndex: startIndex };
  }

  const tableRows = rows.map((row, rowIndex) => {
    return new TableRow({
      children: row.map(cellText => {
        return new TableCell({
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: cellText.replace(/\*\*/g, ''),
                  bold: rowIndex === 0,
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

  sections.push(
    new Paragraph({
      children: [new TextRun({ text: title, bold: true, size: 32 })],
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
    })
  );

  const modeLabel = mode === 'critical_appraisal' ? 'Critical Appraisal' : 'Recent Advances (R-A-P-I-D Framework)';
  sections.push(
    new Paragraph({
      children: [new TextRun({ text: modeLabel, italics: true, size: 24, color: '666666' })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 600 },
    })
  );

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

    if (trimmedLine.startsWith('|')) {
      const { table, endIndex } = parseMarkdownTable(lines, i);
      if (table) {
        sections.push(new Paragraph({ spacing: { after: 100 } }));
        sections.push(table);
        sections.push(new Paragraph({ spacing: { after: 200 } }));
        i = endIndex;
        continue;
      }
    }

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
    } else if (trimmedLine.startsWith('- ') || trimmedLine.startsWith('* ')) {
      sections.push(
        new Paragraph({
          children: [new TextRun({ text: '• ' + trimmedLine.substring(2), size: 22 })],
          spacing: { after: 100 },
          indent: { left: 360 },
        })
      );
    } else {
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

// Generate Educational Word document for Critical Appraisal
async function generateCriticalAppraisalWordContent(title: string, pptContent: string): Promise<string> {
  const prompt = `You are an expert medical educator. Create a detailed EDUCATIONAL DOCUMENT for a Critical Appraisal journal club.

**Paper Title:** ${title}

**PPT Content:**
${pptContent.substring(0, 8000)}

Create an expanded educational document covering:
- Study Overview
- Methodology (Detailed)
- Results (Comprehensive)
- Critical Appraisal
- Strengths and Limitations
- Clinical Implications
- Defense Q&A Section (15-20 questions with answers)
- Key References

Format as clean text suitable for Word document.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 8000,
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content || 'Generation failed';
}

// Generate Educational Word document for Recent Advances
async function generateRecentAdvancesWordContent(topic: string, subject: string, pptContent: string): Promise<string> {
  const prompt = `You are an expert medical educator. Create a detailed EDUCATIONAL DOCUMENT for a "Recent Advances" seminar.

**Topic:** ${topic}
**Subject:** ${subject}

**PPT Content:**
${pptContent.substring(0, 8000)}

Create an expanded educational document using R-A-P-I-D Framework with Defense Q&A Section.

Format as clean text suitable for Word document.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 8000,
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content || 'Generation failed';
}

// Generate Word content from title only (fallback when generatedContent is missing)
async function generateWordContentFromTitle(title: string, mode: 'critical_appraisal' | 'recent_advances', subject?: string): Promise<string> {
  console.log(`[Complete Gamma] Generating Word content from title only: ${title}`);

  const prompt = mode === 'critical_appraisal'
    ? `You are an expert medical educator. Create a detailed EDUCATIONAL DOCUMENT for a Critical Appraisal journal club based on the paper title.

**Paper Title:** ${title}

Since we only have the title, create a comprehensive educational document that:
1. Provides general guidance on how to critically appraise a study with this topic
2. Lists key questions to ask when analyzing such studies
3. Common methodological considerations for this type of research
4. Typical strengths and limitations to look for
5. Clinical implications to consider
6. Defense Q&A Section (15-20 questions with model answers about critical appraisal of this topic)

Format as clean markdown text suitable for Word document.`
    : `You are an expert medical educator. Create a detailed EDUCATIONAL DOCUMENT for a "Recent Advances" seminar.

**Topic:** ${title}
**Subject:** ${subject || 'General Medicine'}

Create an educational document using R-A-P-I-D Framework:
- R: Recent developments and breakthroughs
- A: Applications in clinical practice
- P: Practice-changing implications
- I: Implementation challenges
- D: Directions for future research

Include a Defense Q&A Section (15-20 questions with answers).

Format as clean markdown text suitable for Word document.`;

  const completion = await getGroq().chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: 'openai/gpt-oss-120b',
    max_tokens: 8000,
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content || 'Generation failed';
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const body = await request.json();
    const {
      gammaGenerationId,
      orderId,
      paperTitle,
      generatedContent,
      mode = 'critical_appraisal',
      subject,
      internalSecret,
      userEmail: providedUserEmail,
      userId: providedUserId,
    } = body;

    // Allow internal calls with secret (for background processing)
    const isInternalCall = internalSecret === process.env.INTERNAL_API_SECRET;

    let userEmail: string;
    let userId: string;

    if (isInternalCall && providedUserEmail && providedUserId) {
      // Internal call from generate route - trust provided user info
      userEmail = providedUserEmail;
      userId = providedUserId;
      console.log(`[Complete Gamma] Internal call for user: ${userEmail}`);
    } else {
      // Regular authenticated call
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
      userEmail = user.email!;
      userId = user.id;
    }

    // Debug logging for payload issues
    console.log(`[Complete Gamma] Received payload - gammaGenerationId: ${gammaGenerationId}, orderId: ${orderId}, hasContent: ${!!generatedContent}`);

    if (!gammaGenerationId || !orderId) {
      console.error(`[Complete Gamma] Missing required fields - gammaGenerationId: ${gammaGenerationId}, orderId: ${orderId}`);
      return NextResponse.json({
        success: false,
        error: 'Missing gammaGenerationId or orderId',
        debug: { gammaGenerationId: !!gammaGenerationId, orderId: !!orderId }
      }, { status: 400 });
    }

    console.log(`[Complete Gamma] Starting for order ${orderId}, generation ${gammaGenerationId}`);

    // If generatedContent not provided, try to fetch from database (for recovery)
    let contentToUse = generatedContent;
    if (!contentToUse) {
      console.log(`[Complete Gamma] No generatedContent in request, checking database...`);
      const { data: presentation } = await supabase
        .from('jc_presentations')
        .select('generated_content, paper_title')
        .eq('id', orderId)
        .single();

      if (presentation?.generated_content) {
        contentToUse = presentation.generated_content;
        console.log(`[Complete Gamma] Recovered generatedContent from database (${contentToUse.length} chars)`);
      }
    }

    // Poll Gamma until completion
    const gammaResult = await pollGammaUntilDone(gammaGenerationId);

    if (!gammaResult) {
      // Update presentation status to error
      await supabase
        .from('jc_presentations')
        .update({
          status: 'error',
          error_message: 'PPT generation failed after extended wait. Contact support.',
        })
        .eq('id', orderId);

      // Notify user of failure
      await sendPptStatusNotificationResend(
        userEmail,
        orderId,
        paperTitle || 'Unknown paper',
        'failed',
        'Gamma PPT generation timed out'
      );

      return NextResponse.json({
        success: false,
        error: 'Gamma generation failed or timed out',
      }, { status: 500 });
    }

    const timestamp = Date.now();
    const validMode = mode === 'recent_advances' ? 'recent_advances' : 'critical_appraisal';

    // Download and upload PPT
    let storedPptUrl: string | null = null;
    if (gammaResult.url) {
      const pptBuffer = await downloadFile(gammaResult.url);
      const fileType = validMode === 'critical_appraisal' ? 'critical-appraisal' : 'recent-advances';
      const fileName = `${userId}/${timestamp}/${fileType}.pptx`;
      storedPptUrl = await uploadToSupabase(
        supabase,
        fileName,
        pptBuffer,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
    }

    // Generate and upload Word document
    // Always generate Word doc - use generatedContent if available, otherwise fallback to title-based generation
    let storedWordUrl: string | null = null;
    try {
      console.log(`[Complete Gamma] Creating Word document... (hasContent: ${!!generatedContent})`);
      let wordContent: string;

      if (contentToUse) {
        // Use the generated content (from request or recovered from DB)
        if (validMode === 'critical_appraisal') {
          wordContent = await generateCriticalAppraisalWordContent(paperTitle, contentToUse);
        } else {
          wordContent = await generateRecentAdvancesWordContent(paperTitle, subject || 'General Medicine', contentToUse);
        }
      } else {
        // Fallback: generate from title only (for manual triggers or recovery)
        console.log(`[Complete Gamma] No generatedContent available, using title-based fallback`);
        wordContent = await generateWordContentFromTitle(paperTitle, validMode, subject);
      }

      const wordDoc = createWordDocument(paperTitle, wordContent, validMode);
      const wordBuffer = await Packer.toBuffer(wordDoc);
      const fileType = validMode === 'critical_appraisal' ? 'critical-appraisal' : 'recent-advances';
      const wordFileName = `${userId}/${timestamp}/${fileType}-educational.docx`;
      storedWordUrl = await uploadToSupabase(
        supabase,
        wordFileName,
        Buffer.from(wordBuffer),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      console.log(`[Complete Gamma] Word document uploaded: ${storedWordUrl ? 'success' : 'failed'}`);
    } catch (wordError) {
      console.error('[Complete Gamma] Word document generation failed:', wordError);
      // Continue without Word doc - PPT is more important
    }

    // Update presentation record
    await supabase
      .from('jc_presentations')
      .update({
        status: 'done',
        pptx_url: storedPptUrl || gammaResult.url,
        pdf_url: storedWordUrl,
      })
      .eq('id', orderId);

    // Send email notification
    const emailSent = await sendDownloadEmailResend(
      userEmail,
      paperTitle,
      storedPptUrl || gammaResult.url,
      storedWordUrl,
      validMode
    ).then(() => true).catch(() => false);

    // Notify owner of success
    await sendPptStatusNotificationResend(
      userEmail,
      orderId,
      paperTitle,
      'success'
    ).catch(err => console.error('Failed to send status notification:', err));

    console.log(`[Complete Gamma] Done for order ${orderId}`);

    return NextResponse.json({
      success: true,
      pptUrl: storedPptUrl || gammaResult.url,
      wordUrl: storedWordUrl,
      emailSent,
    });

  } catch (error) {
    console.error('[Complete Gamma] Error:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 });
  }
}

export const maxDuration = 300; // 5 minutes
