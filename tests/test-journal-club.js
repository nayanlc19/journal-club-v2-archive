/**
 * Test Journal Club Generator - SKIP PAYMENT, GENERATE OUTPUT
 * 
 * This tests the core pipeline:
 * 1. Download a sample paper (DOI)
 * 2. Run the 8-agent pipeline
 * 3. Generate PowerPoint presentations
 * 4. Show actual output files
 */

const path = require('path');
const fs = require('fs');

// Sample DOI - famous NEJM trial
const TEST_DOI = '10.1056/NEJMoa1409077'; // PARADIGM-HF trial

async function testJournalClubGeneration() {
  console.log('='.repeat(80));
  console.log('TESTING JOURNAL CLUB GENERATOR');
  console.log('='.repeat(80));
  console.log(`DOI: ${TEST_DOI}`);
  console.log('');

  try {
    // Step 1: Fetch PDF
    console.log('[1/4] Fetching PDF from Unpaywall...');
    const { fetchPdfForDoi } = await import('./lib/journal-club/pdf-fetcher.ts');
    
    const pdfResult = await fetchPdfForDoi(TEST_DOI);
    
    if (!pdfResult.success || !pdfResult.pdfBuffer) {
      console.error('❌ Failed to fetch PDF:', pdfResult.error);
      console.log('\nTrying alternative: Download PDF manually and provide path');
      return;
    }
    
    console.log(`✅ PDF fetched (${(pdfResult.pdfBuffer.length / 1024 / 1024).toFixed(2)} MB)`);
    
    // Save PDF temporarily
    const tempPdfPath = path.join(process.cwd(), 'temp_test_paper.pdf');
    fs.writeFileSync(tempPdfPath, pdfResult.pdfBuffer);
    console.log(`   Saved to: ${tempPdfPath}`);
    console.log('');

    // Step 2: Run orchestrator
    console.log('[2/4] Running 8-agent pipeline...');
    console.log('   This will take 3-5 minutes...');
    console.log('');
    
    const { generate299Package } = await import('./lib/journal-club/orchestrator.ts');
    
    const startTime = Date.now();
    const result = await generate299Package(tempPdfPath, (progress) => {
      const emoji = progress.progress < 25 ? '⏳' : 
                    progress.progress < 50 ? '🔄' :
                    progress.progress < 75 ? '⚙️' : '🎨';
      console.log(`   ${emoji} [${progress.progress}%] ${progress.stage}: ${progress.message}`);
    });
    
    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n✅ Pipeline complete in ${elapsedTime}s`);
    console.log('');

    // Step 3: Check outputs
    console.log('[3/4] Checking generated outputs...');
    console.log('');
    
    console.log('📊 PRESENTATIONS:');
    console.log(`   Academic theme: ${result.presentations.academic.length} bytes`);
    console.log(`   Clinical theme: ${result.presentations.clinical.length} bytes`);
    console.log(`   Minimalist theme: ${result.presentations.minimalist.length} bytes`);
    console.log(`   Dark theme: ${result.presentations.dark.length} bytes`);
    console.log('');
    
    console.log('📚 TUTORIAL:');
    console.log(`   Total pages: ${result.tutorial.completeTutorial.totalPages}`);
    console.log(`   Sections: ${result.tutorial.completeTutorial.sections.length}`);
    result.tutorial.completeTutorial.sections.forEach((section, idx) => {
      console.log(`      ${idx + 1}. ${section.sectionTitle} (${section.pageCount} pages)`);
    });
    console.log('');
    
    console.log('❓ DEFENSE Q&A:');
    console.log(`   Easy questions: ${result.tutorial.defenseQA.easy.length}`);
    console.log(`   Moderate questions: ${result.tutorial.defenseQA.moderate.length}`);
    console.log(`   Tough questions: ${result.tutorial.defenseQA.tough.length}`);
    console.log(`   Total: ${result.tutorial.defenseQA.totalQuestions}`);
    console.log('');
    
    console.log('🔬 WEB RESEARCH:');
    console.log(`   Editorials: ${result.tutorial.webResearch.editorials.length}`);
    console.log(`   Meta-analyses: ${result.tutorial.webResearch.metaAnalyses.length}`);
    console.log(`   Guidelines: ${result.tutorial.webResearch.guidelines.length}`);
    console.log('');

    // Step 4: Save outputs to disk
    console.log('[4/4] Saving outputs to disk...');
    const outputDir = path.join(process.cwd(), 'test_output');
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir);
    }
    
    // Save PowerPoints
    fs.writeFileSync(path.join(outputDir, 'academic.pptx'), result.presentations.academic);
    fs.writeFileSync(path.join(outputDir, 'clinical.pptx'), result.presentations.clinical);
    fs.writeFileSync(path.join(outputDir, 'minimalist.pptx'), result.presentations.minimalist);
    fs.writeFileSync(path.join(outputDir, 'dark.pptx'), result.presentations.dark);
    
    console.log(`✅ Saved 4 PowerPoint files to ${outputDir}`);
    console.log('');
    
    // Show sample Q&A
    console.log('📋 SAMPLE DEFENSE QUESTIONS:');
    console.log('');
    console.log('Easy Question:');
    console.log(`Q: ${result.tutorial.defenseQA.easy[0].question}`);
    console.log(`A: ${result.tutorial.defenseQA.easy[0].answer.slice(0, 200)}...`);
    console.log('');
    console.log('Tough Question:');
    console.log(`Q: ${result.tutorial.defenseQA.tough[0].question}`);
    console.log(`A: ${result.tutorial.defenseQA.tough[0].answer.slice(0, 200)}...`);
    console.log('');
    
    console.log('='.repeat(80));
    console.log('✅ TEST COMPLETE');
    console.log('='.repeat(80));
    console.log(`Open the files in: ${outputDir}`);
    console.log('');
    
    // Cleanup
    fs.unlinkSync(tempPdfPath);
    
  } catch (error) {
    console.error('❌ TEST FAILED:', error.message);
    console.error('');
    console.error('Stack trace:');
    console.error(error.stack);
  }
}

// Run test
testJournalClubGeneration();
