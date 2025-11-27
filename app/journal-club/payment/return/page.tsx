'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Loader2, CheckCircle2, XCircle, Download } from 'lucide-react';

export const dynamic = 'force-dynamic';

function PaymentReturnContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<'processing' | 'success' | 'error'>('processing');
  const [message, setMessage] = useState('Verifying payment...');
  const [downloadUrls, setDownloadUrls] = useState<any>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const processPayment = async () => {
      try {
        const orderId = searchParams?.get('orderId');
        
        if (!orderId) {
          setStatus('error');
          setMessage('Missing order ID');
          return;
        }

        // Get stored PDF and metadata from sessionStorage
        const pdfData = sessionStorage.getItem('jc_pending_pdf');
        const presentationId = sessionStorage.getItem('jc_pending_presentation_id');
        const metadataStr = sessionStorage.getItem('jc_pending_metadata');

        // Validate session
        if (presentationId !== orderId) {
          setStatus('error');
          setMessage('Session expired. Please try again.');
          return;
        }

        const metadata = metadataStr ? JSON.parse(metadataStr) : {};

        // Must have either PDF data OR pdfUrl from metadata (DOI submission)
        if (!pdfData && !metadata.pdfUrl) {
          setStatus('error');
          setMessage('No PDF found. Please try again.');
          return;
        }

        setMessage('Payment verified. Starting presentation generation...');

        // Create FormData
        const formData = new FormData();
        formData.append('presentationId', orderId);
        
        // Add PDF file if uploaded, otherwise backend will download from pdfUrl
        if (pdfData) {
          const base64Response = await fetch(pdfData);
          const blob = await base64Response.blob();
          const pdfFile = new File([blob], 'paper.pdf', { type: 'application/pdf' });
          formData.append('pdfFile', pdfFile);
        }
        
        // Add metadata
        if (metadata.doi) formData.append('doi', metadata.doi);
        if (metadata.paperTitle) formData.append('paperTitle', metadata.paperTitle);
        if (metadata.paperAuthors) formData.append('paperAuthors', metadata.paperAuthors);
        if (metadata.paperYear) formData.append('paperYear', metadata.paperYear.toString());
        if (metadata.pdfUrl) formData.append('pdfUrl', metadata.pdfUrl);

        // Start progress polling
        const pollInterval = setInterval(async () => {
          try {
            const progressResponse = await fetch(`/api/journal-club/progress?id=${orderId}`);
            const progressData = await progressResponse.json();

            if (progressData.progress) {
              setProgress(progressData.progress);
              
              // Update message with progress
              if (progressData.progress < 25) {
                setMessage('Analyzing PDF structure...');
              } else if (progressData.progress < 50) {
                setMessage('Extracting research data...');
              } else if (progressData.progress < 75) {
                setMessage('Generating presentation slides...');
              } else {
                setMessage('Finalizing and uploading files...');
              }
            }

            // Stop polling if completed or error
            if (progressData.status === 'completed' || progressData.status === 'error') {
              clearInterval(pollInterval);
            }
          } catch (err) {
            // Ignore progress polling errors
            console.error('Progress polling error:', err);
          }
        }, 2000); // Poll every 2 seconds

        // Submit to generate API (this starts the generation)
        const response = await fetch('/api/journal-club/generate', {
          method: 'POST',
          body: formData,
        });

        // Stop polling when generation completes
        clearInterval(pollInterval);

        const result = await response.json();

        if (result.success) {
          setStatus('success');
          setMessage('Presentation generated successfully!');
          setDownloadUrls(result.presentation.downloads);
          
          // Clear sessionStorage
          sessionStorage.removeItem('jc_pending_pdf');
          sessionStorage.removeItem('jc_pending_presentation_id');
          sessionStorage.removeItem('jc_pending_metadata');
        } else {
          setStatus('error');
          
          // Show detailed error message
          let errorMsg = result.error || 'Failed to generate presentation';
          if (result.details) {
            errorMsg += `: ${result.details}`;
          }
          
          // Add retry information
          if (result.retryable) {
            errorMsg += '\n\nThis error may be temporary. Please try again.';
          }
          
          setMessage(errorMsg);
        }
      } catch (error) {
        console.error('Error processing payment return:', error);
        setStatus('error');
        
        let errorMsg = 'An unexpected error occurred.';
        if (error instanceof Error) {
          if (error.message.includes('network') || error.message.includes('fetch')) {
            errorMsg = 'Network error. Please check your connection and try again.';
          }
        }
        errorMsg += '\n\nIf this problem persists, please contact support with your order ID.';
        
        setMessage(errorMsg);
      }
    };

    processPayment();
  }, [searchParams]);

  return (
    <div className="container mx-auto py-8 px-4">
      <Card className="max-w-2xl mx-auto">
        <CardHeader>
          <CardTitle>
            {status === 'processing' && 'Processing Payment'}
            {status === 'success' && 'Success!'}
            {status === 'error' && 'Error'}
          </CardTitle>
          <CardDescription>
            {status === 'processing' && 'Please wait while we process your payment and generate your presentation...'}
            {status === 'success' && 'Your journal club presentation is ready!'}
            {status === 'error' && 'Something went wrong'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Status Icon */}
          <div className="flex justify-center">
            {status === 'processing' && (
              <Loader2 className="w-16 h-16 text-blue-500 animate-spin" />
            )}
            {status === 'success' && (
              <CheckCircle2 className="w-16 h-16 text-green-500" />
            )}
            {status === 'error' && (
              <XCircle className="w-16 h-16 text-red-500" />
            )}
          </div>

          {/* Message */}
          <p className="text-center text-lg">{message}</p>

          {/* Progress Bar */}
          {status === 'processing' && progress > 0 && (
            <div className="space-y-2">
              <Progress value={progress} className="w-full" />
              <p className="text-center text-sm text-muted-foreground">
                {progress}% complete
              </p>
            </div>
          )}

          {/* Download Links */}
          {status === 'success' && downloadUrls && (
            <div className="space-y-4">
              <div className="bg-muted p-4 rounded-lg space-y-3">
                <p className="font-semibold">Your files are ready:</p>
                
                {downloadUrls.packageZipUrl && (
                  <Button
                    className="w-full"
                    onClick={() => window.open(downloadUrls.packageZipUrl, '_blank')}
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Download Complete Package (ZIP)
                  </Button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {downloadUrls.presentationAcademicUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(downloadUrls.presentationAcademicUrl, '_blank')}
                    >
                      Academic Theme
                    </Button>
                  )}
                  {downloadUrls.presentationClinicalUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(downloadUrls.presentationClinicalUrl, '_blank')}
                    >
                      Clinical Theme
                    </Button>
                  )}
                  {downloadUrls.presentationMinimalistUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(downloadUrls.presentationMinimalistUrl, '_blank')}
                    >
                      Minimalist Theme
                    </Button>
                  )}
                  {downloadUrls.presentationDarkUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.open(downloadUrls.presentationDarkUrl, '_blank')}
                    >
                      Dark Theme
                    </Button>
                  )}
                </div>

                {downloadUrls.tutorialPdfUrl && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => window.open(downloadUrls.tutorialPdfUrl, '_blank')}
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Tutorial PDF
                  </Button>
                )}
              </div>

              <p className="text-sm text-muted-foreground text-center">
                Download links are valid for 7 days
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-center gap-4">
            {status === 'error' && (
              <Button onClick={() => router.push('/journal-club')}>
                Try Again
              </Button>
            )}
            {status === 'success' && (
              <Button onClick={() => router.push('/journal-club')}>
                Create Another
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gray-50 py-8">
        <Card className="max-w-2xl mx-auto">
          <CardHeader>
            <CardTitle>Processing...</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <Loader2 className="h-8 w-8 animate-spin mx-auto" />
          </CardContent>
        </Card>
      </div>
    }>
      <PaymentReturnContent />
    </Suspense>
  );
}
