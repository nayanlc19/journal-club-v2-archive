import nodemailer from 'nodemailer';
import { google } from 'googleapis';

// Owner email for BCC on all customer emails and payment notifications
const OWNER_EMAIL = 'nayanlc19@gmail.com';

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

async function getTransporter() {
  if (!transporter) {
    const gmailUser = process.env.GMAIL_USER;

    // Check for OAuth2 credentials first
    const clientId = process.env.GMAIL_CLIENT_ID;
    const clientSecret = process.env.GMAIL_CLIENT_SECRET;
    const refreshToken = process.env.GMAIL_REFRESH_TOKEN;

    // If OAuth2 credentials exist, use OAuth2
    if (clientId && clientSecret && refreshToken && gmailUser) {
      console.log('[Email] Using Gmail OAuth2 authentication');

      const oauth2Client = new google.auth.OAuth2(
        clientId,
        clientSecret,
        'https://developers.google.com/oauthplayground'
      );

      oauth2Client.setCredentials({
        refresh_token: refreshToken
      });

      const accessToken = await oauth2Client.getAccessToken();

      transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          type: 'OAuth2',
          user: gmailUser,
          clientId: clientId,
          clientSecret: clientSecret,
          refreshToken: refreshToken,
          accessToken: accessToken.token || undefined,
        },
      });
    }
    // Fall back to App Password if no OAuth2
    else if (gmailUser && process.env.GMAIL_APP_PASSWORD) {
      console.log('[Email] Using Gmail App Password authentication');

      transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: gmailUser,
          pass: process.env.GMAIL_APP_PASSWORD,
        },
      });
    } else {
      throw new Error('Gmail credentials not configured. Need either OAuth2 (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) or App Password (GMAIL_APP_PASSWORD)');
    }
  }

  return transporter;
}

export async function sendDownloadEmailGmail(
  email: string,
  title: string,
  pptUrl: string | null,
  wordUrl: string | null,
  mode: 'critical_appraisal' | 'recent_advances'
): Promise<boolean> {
  // Check for either OAuth2 or App Password credentials
  const hasOAuth2 = process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN;
  const hasAppPassword = process.env.GMAIL_APP_PASSWORD;

  if (!process.env.GMAIL_USER || (!hasOAuth2 && !hasAppPassword)) {
    console.log('[Email] No GMAIL credentials configured, skipping email');
    return false;
  }

  const modeLabel = mode === 'critical_appraisal' ? 'Critical Appraisal' : 'Recent Advances';
  const frameworkNote = mode === 'recent_advances' ? ' (R-A-P-I-D Framework)' : '';

  try {
    const transporter = await getTransporter();

    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: email,
      bcc: OWNER_EMAIL, // BCC owner on all download emails
      subject: `Your ${modeLabel} Presentation is Ready: ${title.substring(0, 50)}...`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #6366f1;">Your ${modeLabel} Presentation is Ready!</h1>

          <p>Hello,</p>

          <p>Your ${modeLabel.toLowerCase()}${frameworkNote} for <strong>"${title}"</strong> has been generated successfully.</p>

          <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0; color: #374151;">Download Your Files</h2>

            ${pptUrl ? `
            <a href="${pptUrl}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; margin: 10px 5px 10px 0;">
              📊 PowerPoint (30 slides)
            </a>
            ` : ''}

            ${wordUrl ? `
            <a href="${wordUrl}" style="display: inline-block; background: #059669; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; margin: 10px 5px 10px 0;">
              📄 Educational Word Doc
            </a>
            ` : ''}

            <p style="color: #6b7280; font-size: 14px; margin-top: 15px;">
              Links expire in 48 hours
            </p>
          </div>

          ${mode === 'recent_advances' ? `
          <div style="background: #dbeafe; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0; color: #1e40af;">
              <strong>📚 Word Document includes:</strong> Expanded R-A-P-I-D content, detailed PESTLE analysis, and 15-20 Defense Q&A with model answers.
            </p>
          </div>
          ` : `
          <div style="background: #fef3c7; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0; color: #92400e;">
              <strong>📋 Presentation includes:</strong> Complete critical appraisal framework, strength/limitations analysis, and clinical practice implications.
            </p>
          </div>
          `}

          <p style="color: #6b7280; font-size: 14px; margin-top: 20px;">
            If you have any questions or need further assistance, please reach out to us.
          </p>

          <p style="color: #9ca3af; font-size: 12px; margin-top: 30px; border-top: 1px solid #e5e7eb; padding-top: 20px;">
            SmartDNBPrep Team<br/>
            <em>Preparing DNBHNS candidates since 2024</em>
          </p>
        </div>
      `,
    });

    console.log(`[Email] Successfully sent to: ${email}`);
    return true;
  } catch (error) {
    console.error('[Email] Send error:', error);
    return false;
  }
}

// Send payment notification to owner
export async function sendPaymentNotification(
  customerEmail: string,
  presentationId: string,
  paperTitle: string,
  mode: 'critical_appraisal' | 'recent_advances',
  amount: number = 299
): Promise<boolean> {
  const hasOAuth2 = process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN;
  const hasAppPassword = process.env.GMAIL_APP_PASSWORD;

  if (!process.env.GMAIL_USER || (!hasOAuth2 && !hasAppPassword)) {
    console.log('[Email] No GMAIL credentials configured, skipping payment notification');
    return false;
  }

  const modeLabel = mode === 'critical_appraisal' ? 'Critical Appraisal' : 'Recent Advances';
  const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  try {
    const transporter = await getTransporter();

    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: OWNER_EMAIL,
      subject: `💰 New JC Payment: ₹${amount} - ${modeLabel}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #10b981;">💰 New Journal Club Payment!</h1>

          <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #10b981;">
            <h2 style="margin-top: 0; color: #065f46;">Payment Details</h2>
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Amount:</td>
                <td style="padding: 8px 0; font-weight: bold; color: #065f46;">₹${amount}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Customer:</td>
                <td style="padding: 8px 0;">${customerEmail}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Mode:</td>
                <td style="padding: 8px 0;">${modeLabel}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Paper:</td>
                <td style="padding: 8px 0;">${paperTitle || 'Processing...'}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Presentation ID:</td>
                <td style="padding: 8px 0; font-family: monospace; font-size: 12px;">${presentationId}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Time:</td>
                <td style="padding: 8px 0;">${timestamp}</td>
              </tr>
            </table>
          </div>

          <p style="color: #6b7280; font-size: 14px;">
            PPT generation is in progress. You'll receive the download links email (as BCC) once the presentation is ready.
          </p>

          <p style="color: #9ca3af; font-size: 12px; margin-top: 30px; border-top: 1px solid #e5e7eb; padding-top: 20px;">
            SmartDNBPrep - Automated Payment Notification
          </p>
        </div>
      `,
    });

    console.log(`[Email] Payment notification sent to owner for: ${customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Payment notification error:', error);
    return false;
  }
}

// Send PPT status notification to owner (success or failure)
export async function sendPptStatusNotification(
  customerEmail: string,
  presentationId: string,
  paperTitle: string,
  status: 'success' | 'failed',
  errorMessage?: string
): Promise<boolean> {
  const hasOAuth2 = process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN;
  const hasAppPassword = process.env.GMAIL_APP_PASSWORD;

  if (!process.env.GMAIL_USER || (!hasOAuth2 && !hasAppPassword)) {
    console.log('[Email] No GMAIL credentials configured, skipping status notification');
    return false;
  }

  const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const isSuccess = status === 'success';

  try {
    const transporter = await getTransporter();

    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: OWNER_EMAIL,
      subject: isSuccess
        ? `✅ PPT Sent: ${paperTitle.substring(0, 40)}...`
        : `❌ PPT Failed: ${paperTitle.substring(0, 40)}...`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: ${isSuccess ? '#10b981' : '#ef4444'};">
            ${isSuccess ? '✅ PPT Successfully Sent!' : '❌ PPT Generation Failed'}
          </h1>

          <div style="background: ${isSuccess ? '#ecfdf5' : '#fef2f2'}; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid ${isSuccess ? '#10b981' : '#ef4444'};">
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Customer:</td>
                <td style="padding: 8px 0;">${customerEmail}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Paper:</td>
                <td style="padding: 8px 0;">${paperTitle}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Status:</td>
                <td style="padding: 8px 0; font-weight: bold; color: ${isSuccess ? '#065f46' : '#991b1b'};">
                  ${isSuccess ? 'Email Sent to Customer' : 'Generation Failed'}
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Presentation ID:</td>
                <td style="padding: 8px 0; font-family: monospace; font-size: 12px;">${presentationId}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Time:</td>
                <td style="padding: 8px 0;">${timestamp}</td>
              </tr>
              ${!isSuccess && errorMessage ? `
              <tr>
                <td style="padding: 8px 0; color: #6b7280;">Error:</td>
                <td style="padding: 8px 0; color: #991b1b;">${errorMessage}</td>
              </tr>
              ` : ''}
            </table>
          </div>

          ${!isSuccess ? `
          <p style="color: #991b1b; font-size: 14px;">
            ⚠️ Customer may need a refund or manual intervention.
          </p>
          ` : ''}

          <p style="color: #9ca3af; font-size: 12px; margin-top: 30px; border-top: 1px solid #e5e7eb; padding-top: 20px;">
            SmartDNBPrep - Automated Status Notification
          </p>
        </div>
      `,
    });

    console.log(`[Email] PPT status notification sent to owner: ${status}`);
    return true;
  } catch (error) {
    console.error('[Email] PPT status notification error:', error);
    return false;
  }
}
