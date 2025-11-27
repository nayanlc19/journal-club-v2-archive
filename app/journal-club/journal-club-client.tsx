'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/theme-toggle';
import AuthButton from '@/components/AuthButton';
import {
  Sparkles, FileText, Check, Upload, Clock, Mail, Search, BookOpen,
  TrendingUp, ArrowRight, AlertCircle, GraduationCap, Zap, Shield,
  Star, ChevronRight, X
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';


declare global {
  interface Window {
    Razorpay: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayResponse) => void;
  prefill: {
    name?: string;
    email?: string;
  };
  theme: {
    color: string;
  };
  modal?: {
    ondismiss?: () => void;
  };
}

interface RazorpayInstance {
  open: () => void;
}

interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface UserInfo {
  email: string;
  name: string;
}

interface JournalClubClientProps {
  initialUser: UserInfo | null;
}

type Step = 'initial' | 'validating' | 'preview' | 'payment' | 'processing' | 'complete';
type GenerationMode = 'critical-appraisal-pdf' | 'critical-appraisal-text' | 'critical-appraisal-topic' | 'recent-advances-topic' | 'recent-advances-pdf';
type ActiveTab = 'critical-appraisal' | 'recent-advances';

interface ValidationPreview {
  title: string;
  wordCount: number;
  pageCount?: number;
  contentType: 'full_paper' | 'abstract_only' | 'insufficient';
  warning?: string;
  cachedPdfUrl?: string;
  pdfSource?: string;
}

interface SystemCheck {
  groq: boolean;
  gamma: boolean;
  email: boolean;
  allGreen: boolean;
}

export default function JournalClubClient({ initialUser }: JournalClubClientProps) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('initial');
  const [userInfo] = useState<UserInfo | null>(initialUser);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeMode, setActiveMode] = useState<GenerationMode | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('critical-appraisal');

  // Critical Appraisal - Text paste state
  const [textInput, setTextInput] = useState('');

  // Critical Appraisal - Topic search state
  const [caTopicInput, setCaTopicInput] = useState('');
  const [caSubjectInput, setCaSubjectInput] = useState('');

  // Recent Advances Topic state
  const [topicInput, setTopicInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');

  // Payment state
  const [presentationId, setPresentationId] = useState('');

  // Upload state
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Processing state
  const [timeRemaining, setTimeRemaining] = useState(300);
  const [processingMessage, setProcessingMessage] = useState('Starting...');

  // Validation state
  const [validationPreview, setValidationPreview] = useState<ValidationPreview | null>(null);
  const [systemCheck, setSystemCheck] = useState<SystemCheck | null>(null);
  const [pendingInput, setPendingInput] = useState<string | null>(null);

  // Load Razorpay script
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    document.body.appendChild(script);
    return () => {
      document.body.removeChild(script);
    };
  }, []);

  // Countdown timer during processing
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (step === 'processing' && timeRemaining > 0) {
      timer = setInterval(() => {
        setTimeRemaining((prev) => Math.max(0, prev - 1));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [step, timeRemaining]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Unified validation for all content types
  const validateContent = async (type: 'pdf' | 'text' | 'topic', input: string, mode: GenerationMode) => {
    setStep('validating');
    setError('');
    setValidationPreview(null);
    setSystemCheck(null);

    try {
      const body: Record<string, unknown> = { type, runSystemCheck: true };

      if (type === 'pdf') {
        body.pdfUrl = input;
      } else if (type === 'text') {
        body.textContent = input;
        body.isAbstractOnly = input.length < 2000; // Heuristic: less than 2000 chars likely abstract
      } else if (type === 'topic') {
        // For Critical Appraisal topic search
        if (mode === 'critical-appraisal-topic') {
          body.topic = caTopicInput;
          body.subject = caSubjectInput;
          body.useCriticalAppraisalSources = true;
        } else {
          // For Recent Advances
          body.topic = topicInput;
          body.subject = subjectInput;
        }
      }

      const res = await fetch('/api/journal-club/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await res.json();

      if (!data.valid) {
        setError(data.error || 'Validation failed');
        setStep('initial');
        return false;
      }

      setValidationPreview(data.preview);
      setSystemCheck(data.systemCheck);
      setPendingInput(input);
      setActiveMode(mode);
      setStep('preview');
      return true;

    } catch {
      setError('Validation failed. Please try again.');
      setStep('initial');
      return false;
    }
  };

  const initiatePayment = async (mode: GenerationMode, callback: (presentationId: string) => void) => {
    if (!userInfo) {
      setError('Please sign in to generate presentations');
      return;
    }

    setLoading(true);
    setError('');
    setActiveMode(mode);

    try {
      // Create order for all users (including owner) to get presentationId
      const res = await fetch('/api/journal-club/create-order-v2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: mode.includes('critical') ? 'critical_appraisal' : 'recent_advances',
        }),
      });

      const data = await res.json();

      if (!data.success) {
        throw new Error(data.error || 'Failed to create order');
      }

      setPresentationId(data.presentationId);

      // Owner bypass - skip payment after getting presentationId
      const isOwner = userInfo.email === 'nayanlc19@gmail.com';
      if (isOwner) {
        setLoading(false);
        callback(data.presentationId);
        return;
      }

      const options: RazorpayOptions = {
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: 'SmartDNBPrep',
        description: mode.includes('critical') ? 'Critical Appraisal PPT' : 'Recent Advances PPT',
        order_id: data.orderId,
        handler: async () => {
          // Poll to confirm payment is marked as paid
          let attempts = 0;
          const maxAttempts = 10;
          const checkPaymentStatus = async (): Promise<boolean> => {
            try {
              const res = await fetch(`/api/journal-club/check-access?presentationId=${data.presentationId}`);
              const result = await res.json();
              return result.paymentStatus === 'paid';
            } catch {
              return false;
            }
          };

          // Poll for payment confirmation
          while (attempts < maxAttempts) {
            await new Promise(r => setTimeout(r, 1000)); // Wait 1 second
            const isPaid = await checkPaymentStatus();
            if (isPaid) {
              setLoading(false);
              callback(data.presentationId);
              return;
            }
            attempts++;
          }

          // Fallback: proceed after timeout (webhook might be slow)
          setLoading(false);
          callback(data.presentationId);
        },
        prefill: {
          name: userInfo.name,
          email: userInfo.email,
        },
        theme: {
          color: '#6366f1',
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
            setActiveMode(null);
          },
        },
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start payment';
      setError(errorMessage);
      setLoading(false);
      setActiveMode(null);
    }
  };

  // Proceed to payment after user confirms preview
  const proceedToPayment = async () => {
    if (!pendingInput || !activeMode) return;

    setLoading(true);
    try {
      // For PDF, run system check again
      if (activeMode.includes('pdf')) {
        const res = await fetch('/api/journal-club/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'pdf', pdfUrl: pendingInput, runSystemCheck: true }),
        });
        const data = await res.json();

        if (!data.systemCheck?.allGreen) {
          setError('System temporarily unavailable. Please try again in a few minutes.');
          setLoading(false);
          return;
        }
      }

      // All systems green, proceed to payment
      initiatePayment(activeMode, (pid) => startGeneration(pendingInput, activeMode, pid));
    } catch {
      setError('System check failed. Please try again.');
      setLoading(false);
    }
  };

  const handleFileUpload = async (file: File, mode: GenerationMode) => {
    if (!file || !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please upload a PDF file');
      return;
    }

    setLoading(true);
    setUploadProgress(0);
    setError('');
    setStep('validating');
    setActiveMode(mode);

    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();

    if (!session?.access_token || !session.user) {
      setError('Please sign in to upload files');
      setLoading(false);
      setStep('initial');
      return;
    }

    try {
      const timestamp = Date.now();
      const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
      const storagePath = `journal-club/${session.user.id}/${timestamp}_${sanitizedName}`;
      setUploadProgress(10);

      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('pdfs')
        .upload(storagePath, file, {
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) {
        setError(`Upload failed: ${uploadError.message}`);
        setLoading(false);
        setStep('initial');
        return;
      }

      setUploadProgress(50);

      const { data: urlData } = supabase.storage
        .from('pdfs')
        .getPublicUrl(storagePath);

      setUploadProgress(100);
      setLoading(false);
      await validateContent('pdf', urlData.publicUrl, mode);

    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      setLoading(false);
      setStep('initial');
    }
  };

  const startGeneration = useCallback(async (input: string, mode: GenerationMode, orderId?: string) => {
    setStep('processing');
    setTimeRemaining(300);
    setActiveMode(mode);

    const isCriticalAppraisal = mode.includes('critical');
    const messages = isCriticalAppraisal
      ? [
          'Extracting text from PDF...',
          'Analyzing paper methodology...',
          'Generating critical appraisal...',
          'Adding appraisal checklist...',
          'Creating presentation slides...',
          'Generating PowerPoint file...',
          'Sending email with download links...',
        ]
      : [
          'Researching latest literature...',
          'Analyzing recent trials and studies...',
          'Identifying practice-changing findings...',
          'Analyzing PESTLE implications...',
          'Creating presentation slides...',
          'Generating PowerPoint file...',
          'Sending email with download links...',
        ];

    setProcessingMessage(messages[0]);

    try {
      let msgIndex = 0;
      const msgTimer = setInterval(() => {
        msgIndex = (msgIndex + 1) % messages.length;
        setProcessingMessage(messages[msgIndex]);
      }, 15000);

      const res = await fetch('/api/journal-club/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input,
          isPdfUpload: mode.includes('pdf'),
          isTextInput: mode === 'critical-appraisal-text',
          isTopicSearch: mode === 'critical-appraisal-topic' || mode === 'recent-advances-topic',
          mode: isCriticalAppraisal ? 'critical_appraisal' : 'recent_advances',
          topic: mode === 'critical-appraisal-topic' ? caTopicInput : mode === 'recent-advances-topic' ? topicInput : undefined,
          subject: mode === 'critical-appraisal-topic' ? caSubjectInput : mode === 'recent-advances-topic' ? subjectInput : undefined,
          orderId: orderId || presentationId,
          textContent: mode === 'critical-appraisal-text' ? textInput : undefined,
          useCriticalAppraisalSources: mode === 'critical-appraisal-topic',
          cachedPdfUrl: validationPreview?.cachedPdfUrl,
        }),
      });

      clearInterval(msgTimer);

      const data = await res.json();

      if (data.success) {
        // Redirect to success page - handles both immediate completion and async processing
        // When status is 'processing', user will get email with download links
        router.push(`/journal-club/payment/success?presentationId=${orderId || presentationId}`);
      } else {
        if (data.canUploadPdf) {
          setError(data.error || 'PDF not available. Please upload the PDF directly.');
        } else {
          setError(data.error || 'Generation failed');
        }
        setStep('initial');
      }
    } catch (err: unknown) {
      // Handle network errors, timeouts, and JSON parse errors more gracefully
      let errorMessage = 'Generation failed';
      if (err instanceof Error) {
        if (err.message.includes('Unexpected token') || err.message.includes('<!DOCTYPE')) {
          // Server returned HTML instead of JSON (likely timeout/502 error)
          errorMessage = 'Server is busy. Please wait a few minutes and check your email for download links. If the issue persists, contact support.';
        } else {
          errorMessage = err.message;
        }
      }
      setError(errorMessage);
      setStep('initial');
    } finally {
      setLoading(false);
    }
  }, [presentationId, topicInput, subjectInput, caTopicInput, caSubjectInput, textInput, validationPreview]);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent, mode: GenerationMode) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0], mode);
    }
  };

  const resetFlow = () => {
    setStep('initial');
    setPresentationId('');
    setUploadProgress(0);
    setTimeRemaining(300);
    setProcessingMessage('Starting...');
    setError('');
    setLoading(false);
    setTextInput('');
    setCaTopicInput('');
    setCaSubjectInput('');
    setTopicInput('');
    setSubjectInput('');
    setActiveMode(null);
    setValidationPreview(null);
    setSystemCheck(null);
    setPendingInput(null);
  };

  // Handle Text paste validation for Critical Appraisal
  const handleTextValidate = () => {
    if (!textInput.trim()) return;
    validateContent('text', textInput, 'critical-appraisal-text');
  };

  // Handle Topic search validation for Critical Appraisal
  const handleCaTopicValidate = () => {
    if (!caTopicInput.trim() || !caSubjectInput.trim()) return;
    validateContent('topic', caTopicInput, 'critical-appraisal-topic');
  };

  // Handle Topic validation for Recent Advances
  const handleTopicValidate = () => {
    if (!topicInput.trim() || !subjectInput.trim()) return;
    validateContent('topic', topicInput, 'recent-advances-topic');
  };

  // Shared nav component
  const NavBar = () => (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-100 dark:border-slate-800">
      <div className="container mx-auto px-6 py-4 flex justify-between items-center">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center">
            <GraduationCap className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">SmartDNB</span>
        </Link>
        <div className="flex items-center gap-4">
          <Link href="/pricing"><Button variant="ghost" size="sm">Pricing</Button></Link>
          <ThemeToggle />
          <AuthButton />
        </div>
      </div>
    </nav>
  );

  // Validating screen
  if (step === 'validating') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-violet-50 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950">
        <NavBar />
        <div className="pt-24 pb-16 px-6">
          <div className="container mx-auto max-w-lg">
            <div className="bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20 dark:border-slate-700/50 p-10">
              <div className="text-center space-y-6">
                <div className="relative">
                  <div className="w-24 h-24 mx-auto rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/30">
                    <div className="w-12 h-12 border-4 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                  <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 bg-indigo-100 dark:bg-indigo-900 rounded-full">
                    <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Validating</span>
                  </div>
                </div>
                <div className="pt-4">
                  <h3 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
                    Checking Your Content
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400">
                    {uploadProgress < 50 ? 'Uploading file...' : 'Verifying content and systems...'}
                  </p>
                </div>
                <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-violet-600 transition-all duration-500"
                    style={{ width: `${Math.max(uploadProgress, 30)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500">This takes just a few seconds...</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Preview screen - shows validation results
  if (step === 'preview' && validationPreview) {
    const isCritical = activeMode?.includes('critical');
    const isTopicMode = activeMode === 'recent-advances-topic' || activeMode === 'critical-appraisal-topic';
    const isTextMode = activeMode === 'critical-appraisal-text';

    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-violet-50 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950">
        <NavBar />
        <div className="pt-24 pb-16 px-6">
          <div className="container mx-auto max-w-2xl">
            <div className="bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20 dark:border-slate-700/50 overflow-hidden">
              {/* Header */}
              <div className={`p-8 ${isCritical ? 'bg-gradient-to-r from-indigo-500 to-violet-600' : 'bg-gradient-to-r from-orange-500 to-amber-500'}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                      <Check className="w-8 h-8 text-white" />
                    </div>
                    <div>
                      <h3 className="text-2xl font-bold text-white">Ready to Generate!</h3>
                      <p className="text-white/80 text-sm">Confirm details before payment</p>
                    </div>
                  </div>
                  <button onClick={resetFlow} className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors">
                    <X className="w-5 h-5 text-white" />
                  </button>
                </div>
              </div>

              <div className="p-8 space-y-6">
                {/* Content Preview */}
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-6">
                  <div className="flex items-start gap-3 mb-3">
                    {isCritical ? (
                      <BookOpen className="w-5 h-5 text-indigo-500 mt-0.5" />
                    ) : (
                      <TrendingUp className="w-5 h-5 text-orange-500 mt-0.5" />
                    )}
                    <div className="flex-1">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                        {isTopicMode ? 'Topic' : isTextMode ? 'Pasted Content' : 'Document'}
                      </p>
                      <h4 className="font-semibold text-slate-900 dark:text-white line-clamp-3">
                        {validationPreview.title}
                      </h4>
                    </div>
                  </div>

                  {/* Stats */}
                  {validationPreview.wordCount > 0 && (
                    <div className="flex flex-wrap gap-3 mt-4 pt-4 border-t border-slate-200 dark:border-slate-700">
                      {validationPreview.pageCount && (
                        <span className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
                          <FileText className="w-4 h-4" />
                          {validationPreview.pageCount} pages
                        </span>
                      )}
                      <span className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
                        <BookOpen className="w-4 h-4" />
                        {validationPreview.wordCount.toLocaleString()} words
                      </span>
                      <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                        validationPreview.contentType === 'full_paper'
                          ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                          : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                      }`}>
                        {validationPreview.contentType === 'full_paper' ? '✓ Full Paper' : '⚠ Abstract Only'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Error when no full paper - blocks payment */}
                {validationPreview.contentType !== 'full_paper' && (
                  <div className="p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl">
                    <div className="flex gap-3">
                      <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
                      <div className="text-sm text-red-700 dark:text-red-400">
                        <p className="font-medium">Could not access full paper content</p>
                        <p className="mt-1">We cannot process with only the abstract. Please upload the PDF directly to proceed.</p>
                      </div>
                    </div>

                    {/* Helpful PDF Sources - always visible */}
                    <div className="mt-4 p-4 bg-white dark:bg-slate-800 rounded-xl border border-red-100 dark:border-red-900">
                      <p className="font-medium text-slate-700 dark:text-slate-300 text-sm mb-3">📚 Where to download the full PDF:</p>
                      <div className="grid gap-2 text-xs">
                        <a href="https://pubmed.ncbi.nlm.nih.gov/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors">
                          <span className="font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">PubMed</span>
                          <span className="text-slate-500">→ Look for &quot;Free PMC Article&quot; or &quot;Free Full Text&quot; links</span>
                        </a>
                        <a href="https://unpaywall.org/products/extension" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors">
                          <span className="font-bold text-green-600 dark:text-green-400 whitespace-nowrap">Unpaywall</span>
                          <span className="text-slate-500">→ Free browser extension that finds legal PDFs</span>
                        </a>
                        <a href="https://www.ncbi.nlm.nih.gov/pmc/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 transition-colors">
                          <span className="font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">PMC</span>
                          <span className="text-slate-500">→ Free full-text archive of biomedical articles</span>
                        </a>
                        <a href="https://scholar.google.com/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors">
                          <span className="font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">Google Scholar</span>
                          <span className="text-slate-500">→ Click [PDF] links on the right side of results</span>
                        </a>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-500 mt-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                        💡 Once you have the PDF, click &quot;← Back to PPT Generator&quot; and use &quot;Upload PDF&quot; option.
                      </p>
                    </div>
                  </div>
                )}

                {/* Other warnings */}
                {validationPreview.warning && validationPreview.contentType === 'full_paper' && (
                  <div className="flex gap-3 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl">
                    <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0" />
                    <p className="text-sm text-amber-700 dark:text-amber-400">{validationPreview.warning}</p>
                  </div>
                )}

                {/* System Status */}
                {systemCheck && (
                  <div className="flex items-center justify-between p-4 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl">
                    <span className="text-sm font-medium text-blue-700 dark:text-blue-400">System Status</span>
                    <div className="flex gap-4">
                      <span className={`flex items-center gap-1 text-xs font-medium ${systemCheck.groq ? 'text-green-600' : 'text-red-600'}`}>
                        {systemCheck.groq ? '✓' : '✗'} AI
                      </span>
                      <span className={`flex items-center gap-1 text-xs font-medium ${systemCheck.gamma ? 'text-green-600' : 'text-red-600'}`}>
                        {systemCheck.gamma ? '✓' : '✗'} PPT
                      </span>
                      <span className={`flex items-center gap-1 text-xs font-medium ${systemCheck.email ? 'text-green-600' : 'text-red-600'}`}>
                        {systemCheck.email ? '✓' : '✗'} Email
                      </span>
                    </div>
                  </div>
                )}

                {/* What you'll get */}
                <div className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-800/50 dark:to-slate-800/30 rounded-2xl p-5">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
                    <Star className="w-4 h-4 text-amber-500" />
                    What you&apos;ll receive:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-center gap-3 p-3 bg-white dark:bg-slate-800 rounded-xl">
                      <div className="w-10 h-10 rounded-lg bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center">
                        <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">PowerPoint</p>
                        <p className="text-xs text-slate-500">30 professional slides</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 p-3 bg-white dark:bg-slate-800 rounded-xl">
                      <div className="w-10 h-10 rounded-lg bg-violet-100 dark:bg-violet-900/50 flex items-center justify-center">
                        <BookOpen className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">Word Document</p>
                        <p className="text-xs text-slate-500">Defense Q&A included</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Error */}
                {error && (
                  <div className="p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl">
                    <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-3 pt-2">
                  <Button onClick={resetFlow} variant="outline" className="flex-1 border-gray-300 text-gray-600 hover:bg-gray-50" disabled={loading}>
                    ← Back to PPT Generator
                  </Button>
                  {validationPreview.contentType === 'full_paper' && (
                    <Button
                      onClick={proceedToPayment}
                      disabled={loading || !systemCheck?.allGreen}
                      className={`flex-1 text-white ${isCritical
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700'
                        : 'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600'
                      }`}
                    >
                      {loading ? (
                        <div className="flex items-center gap-2">
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Processing...
                        </div>
                      ) : (
                        <span className="flex items-center gap-2">
                          Pay ₹299 <ArrowRight className="w-4 h-4" />
                        </span>
                      )}
                    </Button>
                  )}
                </div>

                <p className="text-xs text-center text-slate-500">
                  Secure payment via Razorpay. Delivery within 5 minutes.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Processing & Complete screens
  if (step === 'processing' || step === 'complete') {
    const isCritical = activeMode?.includes('critical');
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-violet-50 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950">
        <NavBar />
        <div className="pt-24 pb-16 px-6">
          <div className="container mx-auto max-w-2xl">
            <div className="bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20 dark:border-slate-700/50 overflow-hidden">
              {step === 'processing' ? (
                <>
                  <div className={`p-8 ${isCritical ? 'bg-gradient-to-r from-indigo-500 to-violet-600' : 'bg-gradient-to-r from-orange-500 to-amber-500'}`}>
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                        <Clock className="w-8 h-8 text-white animate-pulse" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-bold text-white">Generating Your PPT</h3>
                        <p className="text-white/80 text-sm">{isCritical ? 'Critical Appraisal' : 'Recent Advances'}</p>
                      </div>
                    </div>
                  </div>
                  <div className="p-8 space-y-6">
                    <div className="text-center">
                      <div className="text-6xl font-mono font-bold bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">
                        {formatTime(timeRemaining)}
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 mt-2">{processingMessage}</p>
                    </div>
                    <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-1000 ${isCritical ? 'bg-gradient-to-r from-indigo-500 to-violet-600' : 'bg-gradient-to-r from-orange-500 to-amber-500'}`}
                        style={{ width: `${((300 - timeRemaining) / 300) * 100}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-3 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl">
                      <Mail className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      <p className="text-sm text-amber-700 dark:text-amber-400">
                        Download links will be sent to <strong>{userInfo?.email}</strong>
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-8 bg-gradient-to-r from-emerald-500 to-teal-500">
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                        <Mail className="w-8 h-8 text-white" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-bold text-white">Check Your Email!</h3>
                        <p className="text-white/80 text-sm">{userInfo?.email}</p>
                      </div>
                    </div>
                  </div>
                  <div className="p-8 space-y-6">
                    <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-6">
                      <p className="font-medium text-slate-700 dark:text-slate-300 mb-4">
                        Your presentation is being generated! You&apos;ll receive an email with:
                      </p>
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
                            <Check className="w-5 h-5 text-emerald-600" />
                          </div>
                          <span className="text-slate-700 dark:text-slate-300">PowerPoint presentation (30 slides)</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
                            <Check className="w-5 h-5 text-emerald-600" />
                          </div>
                          <span className="text-slate-700 dark:text-slate-300">Educational Word document with Q&A</span>
                        </div>
                      </div>
                      <div className="mt-4 pt-4 border-t border-emerald-200 dark:border-emerald-800">
                        <p className="text-sm text-slate-600 dark:text-slate-400">
                          <strong>Note:</strong> Links expire in 48 hours. Check spam folder if not received.
                        </p>
                      </div>
                    </div>
                    <Button onClick={resetFlow} variant="outline" className="w-full">
                      Generate Another Presentation
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Main initial screen with beautiful tabbed UI
  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-violet-50 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950">
      <NavBar />

      <div className="pt-24 pb-16 px-6">
        <div className="container mx-auto max-w-4xl">
          {/* Hero Header */}
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-indigo-100 to-violet-100 dark:from-indigo-900/50 dark:to-violet-900/50 border border-indigo-200/50 dark:border-indigo-700/50 mb-6">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span className="text-sm font-medium text-indigo-700 dark:text-indigo-300">Superfast • Instant Delivery</span>
            </div>
            <h1 className="text-4xl lg:text-5xl font-bold mb-4">
              <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 bg-clip-text text-transparent">
                Journal Club PPT Generator
              </span>
            </h1>
            <p className="text-slate-600 dark:text-slate-400 text-lg max-w-2xl mx-auto">
              Create stunning presentations for your seminars in minutes, not hours
            </p>
          </div>

          {/* Auth warning */}
          {!userInfo && (
            <div className="mb-8 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl text-amber-700 dark:text-amber-400 text-center flex items-center justify-center gap-2">
              <AlertCircle className="w-5 h-5" />
              Please sign in to generate presentations
            </div>
          )}

          {/* Global error with helpful sources when PDF access fails */}
          {error && (
            <div className="mb-8 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-2xl">
              <div className="text-red-600 dark:text-red-400 text-center flex items-center justify-center gap-2">
                <AlertCircle className="w-5 h-5" />
                {error}
              </div>
              {/* Show helpful sources when PDF access fails */}
              {(error.toLowerCase().includes('could not access') || error.toLowerCase().includes('pdf not available') || error.toLowerCase().includes('upload the pdf')) && (
                <details className="mt-4 text-sm">
                  <summary className="cursor-pointer text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-medium text-center">
                    📚 Where to find the full paper PDF?
                  </summary>
                  <div className="mt-3 p-4 bg-white dark:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-400 space-y-3">
                    <p className="font-medium text-slate-700 dark:text-slate-300">Try these free resources to download the paper:</p>
                    <div className="grid gap-2 text-xs">
                      <a href="https://pubmed.ncbi.nlm.nih.gov/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors">
                        <span className="font-bold text-blue-600 dark:text-blue-400">PubMed</span>
                        <span className="text-slate-500">→ Look for &quot;Free PMC Article&quot; or &quot;Free Full Text&quot; links</span>
                      </a>
                      <a href="https://unpaywall.org/products/extension" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors">
                        <span className="font-bold text-green-600 dark:text-green-400">Unpaywall Extension</span>
                        <span className="text-slate-500">→ Browser extension that finds free PDFs automatically</span>
                      </a>
                      <a href="https://www.ncbi.nlm.nih.gov/pmc/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 transition-colors">
                        <span className="font-bold text-indigo-600 dark:text-indigo-400">PubMed Central (PMC)</span>
                        <span className="text-slate-500">→ Free full-text archive of biomedical literature</span>
                      </a>
                      <a href="https://www.biomedcentral.com/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/30 transition-colors">
                        <span className="font-bold text-purple-600 dark:text-purple-400">BioMed Central</span>
                        <span className="text-slate-500">→ 300+ peer-reviewed open access journals</span>
                      </a>
                      <a href="https://doaj.org/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors">
                        <span className="font-bold text-amber-600 dark:text-amber-400">DOAJ</span>
                        <span className="text-slate-500">→ Directory of Open Access Journals (6.8M+ articles)</span>
                      </a>
                      <a href="https://core.ac.uk/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/30 transition-colors">
                        <span className="font-bold text-rose-600 dark:text-rose-400">CORE</span>
                        <span className="text-slate-500">→ 219M+ open access research articles aggregator</span>
                      </a>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-500 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                      💡 <strong>Tip:</strong> Once you download the PDF, use &quot;Option 2: Upload PDF&quot; above to generate your presentation.
                    </p>
                  </div>
                </details>
              )}
            </div>
          )}

          {/* Tab Navigation */}
          <div className="flex justify-center mb-8">
            <div className="inline-flex p-1.5 bg-white/50 dark:bg-slate-800/50 backdrop-blur-xl rounded-2xl border border-slate-200/50 dark:border-slate-700/50 shadow-lg">
              <button
                onClick={() => { setActiveTab('critical-appraisal'); setError(''); }}
                className={`flex items-center gap-2 px-6 py-3 rounded-xl font-medium text-sm transition-all ${
                  activeTab === 'critical-appraisal'
                    ? 'bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50'
                }`}
              >
                <BookOpen className="w-4 h-4" />
                Critical Appraisal
              </button>
              <button
                onClick={() => { setActiveTab('recent-advances'); setError(''); }}
                className={`flex items-center gap-2 px-6 py-3 rounded-xl font-medium text-sm transition-all ${
                  activeTab === 'recent-advances'
                    ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/25'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
                Recent Advances
              </button>
            </div>
          </div>

          {/* Content Area */}
          <div className="bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20 dark:border-slate-700/50 overflow-hidden">
            {activeTab === 'critical-appraisal' ? (
              <>
                {/* Critical Appraisal Header */}
                <div className="p-6 bg-gradient-to-r from-indigo-500 to-violet-600">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                        <BookOpen className="w-6 h-6 text-white" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-white">Critical Appraisal</h2>
                        <p className="text-white/80 text-sm">Analyze research papers systematically</p>
                      </div>
                    </div>
                    <div className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-xl">
                      <span className="text-white font-bold">₹299</span>
                    </div>
                  </div>
                </div>

                <div className="p-8 space-y-8">
                  {/* Option 1: PDF Upload (Primary) */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center">
                        <Upload className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      </div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">Option 1: Upload PDF</h3>
                      <span className="px-2 py-0.5 text-xs font-medium bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-400 rounded-full">Recommended</span>
                    </div>

                    <div className="p-4 bg-indigo-50 dark:bg-indigo-950/30 rounded-xl border border-indigo-100 dark:border-indigo-900">
                      <p className="text-xs text-slate-600 dark:text-slate-400 mb-3">
                        Upload the research paper PDF for the most accurate critical appraisal.
                      </p>
                      <div
                        className={`relative border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
                          dragActive
                            ? 'border-indigo-500 bg-indigo-100 dark:bg-indigo-900/50'
                            : 'border-indigo-300 dark:border-indigo-700 hover:border-indigo-400 hover:bg-indigo-100/50 dark:hover:bg-indigo-900/30'
                        }`}
                        onDragEnter={handleDrag}
                        onDragLeave={handleDrag}
                        onDragOver={handleDrag}
                        onDrop={(e) => handleDrop(e, 'critical-appraisal-pdf')}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <input
                          type="file"
                          ref={fileInputRef}
                          accept=".pdf"
                          className="hidden"
                          onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0], 'critical-appraisal-pdf')}
                        />
                        {loading && activeMode === 'critical-appraisal-pdf' ? (
                          <div className="space-y-3">
                            <div className="w-10 h-10 mx-auto border-3 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                            <p className="text-indigo-600 dark:text-indigo-400 font-medium">Uploading... {uploadProgress}%</p>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="w-12 h-12 mx-auto rounded-xl bg-gradient-to-br from-indigo-200 to-violet-200 dark:from-indigo-800 dark:to-violet-800 flex items-center justify-center">
                              <FileText className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                            </div>
                            <div>
                              <p className="text-slate-700 dark:text-slate-300 font-medium text-sm">Drop PDF here or click to browse</p>
                              <p className="text-slate-500 text-xs">Max 50MB</p>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Divider */}
                  <div className="flex items-center gap-4">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                    <span className="text-sm font-medium text-slate-400">OR</span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                  </div>

                  {/* Option 2: Paste Paper Content */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-violet-900/50 flex items-center justify-center">
                        <FileText className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                      </div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">Option 2: Paste Paper Content</h3>
                    </div>

                    <div className="p-4 bg-violet-50 dark:bg-violet-950/30 rounded-xl border border-violet-100 dark:border-violet-900">
                      <p className="text-xs text-slate-600 dark:text-slate-400 mb-2">
                        Can&apos;t get the PDF? Copy-paste the paper content here.
                      </p>
                      <div className="p-3 mb-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg">
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          <strong>Note:</strong> For best results, paste the <strong>full paper text</strong>. If you only have the abstract, we&apos;ll supplement with web search, but output quality may vary.
                        </p>
                      </div>
                      <textarea
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        placeholder="Paste the full paper content here (Introduction, Methods, Results, Discussion, etc.)..."
                        className="w-full h-40 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:ring-2 focus:ring-violet-500 focus:border-transparent resize-none"
                      />
                      <div className="flex items-center justify-between mt-3">
                        <span className="text-xs text-slate-500">
                          {textInput.length > 0 && (
                            textInput.length < 2000
                              ? `⚠️ ${textInput.length} chars - looks like abstract only`
                              : `✓ ${textInput.length.toLocaleString()} chars`
                          )}
                        </span>
                        <Button
                          onClick={handleTextValidate}
                          disabled={loading || !userInfo || !textInput.trim()}
                          className="bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-white"
                        >
                          <span className="flex items-center gap-2">
                            Continue <ChevronRight className="w-4 h-4" />
                          </span>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Divider */}
                  <div className="flex items-center gap-4">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                    <span className="text-sm font-medium text-slate-400">OR</span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                  </div>

                  {/* Option 3: Topic Search */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
                        <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">Option 3: Search by Trial/Topic Name</h3>
                    </div>

                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl border border-emerald-100 dark:border-emerald-900">
                      <p className="text-xs text-slate-600 dark:text-slate-400 mb-2">
                        Enter the trial name (e.g., &quot;PARADIGM-HF&quot;) and we&apos;ll search PubPeer, ClinicalTrials.gov, and critical appraisal resources.
                      </p>
                      <div className="p-3 mb-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg">
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          <strong>Note:</strong> This option uses web search to find information. Results may not be as thorough as uploading the actual PDF.
                        </p>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 block">Trial / Paper Name</label>
                          <input
                            type="text"
                            value={caTopicInput}
                            onChange={(e) => setCaTopicInput(e.target.value)}
                            placeholder="e.g., PARADIGM-HF trial, DAPA-HF study, EMPA-REG OUTCOME"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 block">Subject / Specialty</label>
                          <input
                            type="text"
                            value={caSubjectInput}
                            onChange={(e) => setCaSubjectInput(e.target.value)}
                            placeholder="e.g., Internal Medicine, Cardiology, Endocrinology"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                          />
                        </div>
                        <Button
                          onClick={handleCaTopicValidate}
                          disabled={loading || !userInfo || !caTopicInput.trim() || !caSubjectInput.trim()}
                          className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white"
                        >
                          <span className="flex items-center gap-2">
                            Search & Continue <ChevronRight className="w-4 h-4" />
                          </span>
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Recent Advances Header */}
                <div className="p-6 bg-gradient-to-r from-orange-500 to-amber-500">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                        <TrendingUp className="w-6 h-6 text-white" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-white">Recent Advances</h2>
                        <p className="text-white/80 text-sm">Latest research & PESTLE analysis</p>
                      </div>
                    </div>
                    <div className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-xl">
                      <span className="text-white font-bold">₹299</span>
                    </div>
                  </div>
                </div>

                <div className="p-8 space-y-8">
                  {/* Option 1: Topic Search */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-orange-100 dark:bg-orange-900/50 flex items-center justify-center">
                        <Search className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                      </div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">Option 1: Search by Topic</h3>
                    </div>

                    <div className="space-y-4 p-5 bg-orange-50 dark:bg-orange-950/30 rounded-2xl border border-orange-100 dark:border-orange-900">
                      <div>
                        <label className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-2 block">Topic / Title</label>
                        <input
                          type="text"
                          value={topicInput}
                          onChange={(e) => setTopicInput(e.target.value)}
                          placeholder="e.g., Recent advances in Type 2 Diabetes Management"
                          className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                        />
                      </div>
                      <div>
                        <label className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-2 block">Subject / Specialty</label>
                        <input
                          type="text"
                          value={subjectInput}
                          onChange={(e) => setSubjectInput(e.target.value)}
                          placeholder="e.g., General Medicine, Cardiology, Endocrinology"
                          className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                        />
                      </div>
                      <Button
                        onClick={handleTopicValidate}
                        disabled={loading || !userInfo || !topicInput.trim() || !subjectInput.trim()}
                        className="w-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white"
                      >
                        <span className="flex items-center gap-2">
                          Continue <ChevronRight className="w-4 h-4" />
                        </span>
                      </Button>
                    </div>
                  </div>

                  {/* Divider */}
                  <div className="flex items-center gap-4">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                    <span className="text-sm font-medium text-slate-400">OR</span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                  </div>

                  {/* Option 2: PDF Upload */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center">
                        <Upload className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      </div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">Option 2: Upload Review Article PDF</h3>
                    </div>

                    <div
                      className={`relative border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                        dragActive
                          ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30'
                          : 'border-slate-300 dark:border-slate-600 hover:border-orange-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                      onDragEnter={handleDrag}
                      onDragLeave={handleDrag}
                      onDragOver={handleDrag}
                      onDrop={(e) => handleDrop(e, 'recent-advances-pdf')}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <input
                        type="file"
                        ref={fileInputRef}
                        accept=".pdf"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0], 'recent-advances-pdf')}
                      />
                      {loading && activeMode === 'recent-advances-pdf' ? (
                        <div className="space-y-3">
                          <div className="w-12 h-12 mx-auto border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
                          <p className="text-orange-600 dark:text-orange-400 font-medium">Uploading... {uploadProgress}%</p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-orange-100 to-amber-100 dark:from-orange-900/50 dark:to-amber-900/50 flex items-center justify-center">
                            <FileText className="w-8 h-8 text-orange-500" />
                          </div>
                          <div>
                            <p className="text-slate-700 dark:text-slate-300 font-medium">Drop your PDF here</p>
                            <p className="text-slate-500 text-sm">or click to browse (max 50MB)</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Features Grid */}
          <div className="mt-12 grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { icon: Zap, label: '30 Slides', desc: 'Professional deck' },
              { icon: Mail, label: 'Email Delivery', desc: 'Within 5 mins' },
              { icon: Shield, label: 'Secure Payment', desc: 'Razorpay' },
              { icon: Star, label: 'Premium', desc: 'Quality output' },
            ].map((feature, i) => (
              <div key={i} className="p-4 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm rounded-2xl border border-slate-200/50 dark:border-slate-700/50 text-center">
                <feature.icon className="w-6 h-6 mx-auto mb-2 text-indigo-500" />
                <p className="font-medium text-slate-900 dark:text-white text-sm">{feature.label}</p>
                <p className="text-xs text-slate-500">{feature.desc}</p>
              </div>
            ))}
          </div>

          {/* Trust Badges */}
          <div className="mt-8 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Trusted by <strong className="text-slate-700 dark:text-slate-300">500+</strong> medical students across India
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
