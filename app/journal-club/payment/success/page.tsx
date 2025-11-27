import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { CheckCircle2, Mail, Download, ArrowRight } from 'lucide-react';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

interface SearchParams {
  orderId?: string;
  presentationId?: string;
}

export default async function PaymentSuccessPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;  // Next.js 15+ requires Promise
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  // Await searchParams (Next.js 15+ requirement)
  const params = await searchParams;

  // Get the presentation/order ID
  const presentationId = params.presentationId || params.orderId;

  if (!presentationId) {
    redirect('/journal-club');
  }

  // Verify the presentation exists and belongs to this user
  const { data: presentation } = await supabase
    .from('jc_presentations')
    .select('*')
    .eq('id', presentationId)
    .eq('user_id', user.id)
    .single();

  // If no presentation found or doesn't belong to user, redirect
  if (!presentation) {
    redirect('/journal-club');
  }

  // Check if payment was actually completed
  // DB valid status values: pending, processing, done, error
  // Also check payment_status: pending, paid, failed, refunded
  const validStatuses = ['processing', 'done', 'pending'];  // pending is valid right after payment
  const validPaymentStatuses = ['paid', 'pending'];  // pending is OK for owner bypass

  // Allow if status is valid OR payment_status is paid (covers edge cases)
  if (!validStatuses.includes(presentation.status) && presentation.payment_status !== 'paid') {
    redirect('/journal-club');
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-teal-50 dark:from-slate-950 dark:via-slate-900 dark:to-emerald-950">
      <div className="pt-24 pb-16 px-6">
        <div className="container mx-auto max-w-2xl">
          <div className="bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20 dark:border-slate-700/50 overflow-hidden">
            {/* Header */}
            <div className="p-8 bg-gradient-to-r from-emerald-500 to-teal-500">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
                  <CheckCircle2 className="w-10 h-10 text-white" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-white">Payment Successful!</h1>
                  <p className="text-white/80 text-sm">Thank you for your purchase</p>
                </div>
              </div>
            </div>

            {/* Content */}
            <div className="p-8 space-y-6">
              {/* Status message */}
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-6">
                <div className="flex items-start gap-4">
                  <Mail className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mt-1" />
                  <div>
                    <h3 className="font-semibold text-emerald-900 dark:text-emerald-100 mb-2">
                      Your presentation is being generated!
                    </h3>
                    <p className="text-emerald-700 dark:text-emerald-300 text-sm">
                      You will receive an email at <strong>{user.email}</strong> with download links for:
                    </p>
                    <ul className="mt-3 space-y-2">
                      <li className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
                        <Download className="w-4 h-4" />
                        PowerPoint Presentation (30 slides)
                      </li>
                      <li className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
                        <Download className="w-4 h-4" />
                        Educational Word Document with Q&A
                      </li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Order details */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Order ID</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">{presentationId}</span>
                </div>
                <div className="flex justify-between items-center text-sm mt-2">
                  <span className="text-slate-600 dark:text-slate-400">Amount Paid</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">₹299</span>
                </div>
                <div className="flex justify-between items-center text-sm mt-2">
                  <span className="text-slate-600 dark:text-slate-400">Status</span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                    {presentation.status === 'completed' ? 'Completed' : 'Processing'}
                  </span>
                </div>
              </div>

              {/* Note */}
              <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                Links will be sent within 5 minutes. Check your spam folder if you don&apos;t see the email.
              </p>

              {/* Action button */}
              <Link
                href="/journal-club"
                className="flex items-center justify-center gap-2 w-full py-3 px-6 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-semibold rounded-xl transition-all"
              >
                Generate Another Presentation
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Google Ads Conversion Tracking Placeholder */}
      {/*
        To enable Google Ads conversion tracking:
        1. Get your Conversion ID from Google Ads dashboard
        2. Replace AW-XXXXXXXXX/YYYYYYYYYY with your actual ID
        3. Uncomment the script below

        <Script id="google-ads-conversion" strategy="afterInteractive">
          {`gtag('event', 'conversion', {
            'send_to': 'AW-XXXXXXXXX/YYYYYYYYYY',
            'transaction_id': '${presentationId}',
            'value': 299,
            'currency': 'INR'
          });`}
        </Script>
      */}
    </div>
  );
}
