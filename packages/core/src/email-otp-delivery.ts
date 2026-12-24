/**
 * Delivers one-time codes by email through Resend. Used by the API sign-in and email-change routes; the codes themselves come from `email-otp.ts`.
 */

import { z } from 'zod';

/** Input validators. The sender may be `Name <address>` and must contain no line breaks (header injection). */
const emailSchema = z.string().trim().email().max(254);
const codeSchema = z.string().regex(/^\d{6}$/);
const idempotencyKeySchema = z.string().uuid();
const senderSchema = z
  .string()
  .max(254)
  .refine((value) => {
    if (/[\r\n]/.test(value)) return false;
    const display = /^([^<>]+) <([^<>]+)>$/.exec(value.trim());
    return emailSchema.safeParse(display?.[2] ?? value.trim()).success;
  });
type CodeCopy = { intro: string; text: string };

/** The wording for each purpose. Every purpose is a code that expires; none reveals an account. */
const copyByPurpose: Record<NonNullable<EmailOtpDeliveryMessage['purpose']>, CodeCopy> = {
  'sign-in': {
    intro: 'Use this verification code to sign in:',
    text: 'Your CareerScope verification code is',
  },
  'email-change-current': {
    intro:
      'A request was made to change the sign-in email on your CareerScope account. Use this code to verify access to your current email address. The change will not take effect unless the new address is verified too.',
    text: 'Your CareerScope current-address verification code is',
  },
  'email-change-new': {
    intro:
      'A request was made to use this address for a CareerScope account. Use this code to verify the new address. The change will not take effect unless the current address is verified too.',
    text: 'Your CareerScope new-address verification code is',
  },
  'recovery-setup': {
    intro:
      'A request was made to use this address as the recovery address for a CareerScope account. Use this code to confirm it. Recovery sign-in is not available for 72 hours after it is confirmed.',
    text: 'Your CareerScope recovery-address verification code is',
  },
  'recovery-sign-in': {
    intro:
      'A request was made to recover access to a CareerScope account through this recovery address. Use this code to sign in. If you did not request it, ignore this email.',
    text: 'Your CareerScope recovery sign-in code is',
  },
};

const subjectByPurpose: Record<NonNullable<EmailOtpDeliveryMessage['purpose']>, string> = {
  'sign-in': 'Your CareerScope verification code',
  'email-change-current': 'Verify your CareerScope email change',
  'email-change-new': 'Verify your CareerScope email change',
  'recovery-setup': 'Confirm your CareerScope recovery address',
  'recovery-sign-in': 'Your CareerScope recovery sign-in code',
};

/** Languages a verification email can be sent in; mirrors the web interface locales. */
export type EmailLocale = 'en' | 'te' | 'hi';
const emailLocaleSchema = z.enum(['en', 'te', 'hi']);

/**
 * Telugu/Hindi wording for each purpose. The client sends its interface
 * language with the code request, so a Telugu/Hindi interface does not
 * produce an English-only email. Machine-drafted; native-speaker review is
 * still required before release, like the interface catalogue.
 */
const localizedCopy: Record<
  Exclude<EmailLocale, 'en'>,
  Record<NonNullable<EmailOtpDeliveryMessage['purpose']>, CodeCopy>
> = {
  te: {
    'sign-in': {
      intro: 'సైన్ ఇన్ చేయడానికి ఈ ధృవీకరణ కోడ్‌ను ఉపయోగించండి:',
      text: 'మీ CareerScope ధృవీకరణ కోడ్',
    },
    'email-change-current': {
      intro:
        'మీ CareerScope ఖాతా సైన్-ఇన్ ఇమెయిల్‌ను మార్చడానికి అభ్యర్థన వచ్చింది. మీ ప్రస్తుత ఇమెయిల్ చిరునామా యాక్సెస్‌ను ధృవీకరించడానికి ఈ కోడ్‌ను ఉపయోగించండి. కొత్త చిరునామాను కూడా ధృవీకరిస్తేనే మార్పు అమల్లోకి వస్తుంది.',
      text: 'మీ CareerScope ప్రస్తుత చిరునామా ధృవీకరణ కోడ్',
    },
    'email-change-new': {
      intro:
        'CareerScope ఖాతా కోసం ఈ చిరునామాను ఉపయోగించడానికి అభ్యర్థన వచ్చింది. కొత్త చిరునామాను ధృవీకరించడానికి ఈ కోడ్‌ను ఉపయోగించండి. ప్రస్తుత చిరునామాను కూడా ధృవీకరిస్తేనే మార్పు అమల్లోకి వస్తుంది.',
      text: 'మీ CareerScope కొత్త చిరునామా ధృవీకరణ కోడ్',
    },
    'recovery-setup': {
      intro:
        'CareerScope ఖాతాకు ఈ చిరునామాను రికవరీ చిరునామాగా ఉపయోగించడానికి అభ్యర్థన వచ్చింది. దాన్ని నిర్ధారించడానికి ఈ కోడ్‌ను ఉపయోగించండి. నిర్ధారించిన 72 గంటల వరకు రికవరీ సైన్-ఇన్ అందుబాటులో ఉండదు.',
      text: 'మీ CareerScope రికవరీ చిరునామా ధృవీకరణ కోడ్',
    },
    'recovery-sign-in': {
      intro:
        'ఈ రికవరీ చిరునామా ద్వారా CareerScope ఖాతా యాక్సెస్‌ను తిరిగి పొందడానికి అభ్యర్థన వచ్చింది. సైన్ ఇన్ చేయడానికి ఈ కోడ్‌ను ఉపయోగించండి. మీరు అభ్యర్థించకపోతే, ఈ ఇమెయిల్‌ను పట్టించుకోకండి.',
      text: 'మీ CareerScope రికవరీ సైన్-ఇన్ కోడ్',
    },
  },
  hi: {
    'sign-in': {
      intro: 'साइन इन करने के लिए इस सत्यापन कोड का उपयोग करें:',
      text: 'आपका CareerScope सत्यापन कोड है',
    },
    'email-change-current': {
      intro:
        'आपके CareerScope खाते का साइन-इन ईमेल बदलने का अनुरोध किया गया है। अपने वर्तमान ईमेल पते की पहुँच सत्यापित करने के लिए इस कोड का उपयोग करें। बदलाव तभी लागू होगा जब नया पता भी सत्यापित हो।',
      text: 'आपका CareerScope वर्तमान-पता सत्यापन कोड है',
    },
    'email-change-new': {
      intro:
        'CareerScope खाते के लिए इस पते का उपयोग करने का अनुरोध किया गया है। नया पता सत्यापित करने के लिए इस कोड का उपयोग करें। बदलाव तभी लागू होगा जब वर्तमान पता भी सत्यापित हो।',
      text: 'आपका CareerScope नया-पता सत्यापन कोड है',
    },
    'recovery-setup': {
      intro:
        'CareerScope खाते के लिए इस पते को रिकवरी पते के रूप में उपयोग करने का अनुरोध किया गया है। इसे पुष्ट करने के लिए इस कोड का उपयोग करें। पुष्टि के 72 घंटे तक रिकवरी साइन-इन उपलब्ध नहीं होगा।',
      text: 'आपका CareerScope रिकवरी-पता सत्यापन कोड है',
    },
    'recovery-sign-in': {
      intro:
        'इस रिकवरी पते के माध्यम से CareerScope खाते की पहुँच वापस पाने का अनुरोध किया गया है। साइन इन करने के लिए इस कोड का उपयोग करें। यदि आपने अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा करें।',
      text: 'आपका CareerScope रिकवरी साइन-इन कोड है',
    },
  },
};

const localizedSubject: Record<
  Exclude<EmailLocale, 'en'>,
  Record<NonNullable<EmailOtpDeliveryMessage['purpose']>, string>
> = {
  te: {
    'sign-in': 'మీ CareerScope ధృవీకరణ కోడ్',
    'email-change-current': 'మీ CareerScope ఇమెయిల్ మార్పును ధృవీకరించండి',
    'email-change-new': 'మీ CareerScope ఇమెయిల్ మార్పును ధృవీకరించండి',
    'recovery-setup': 'మీ CareerScope రికవరీ చిరునామాను నిర్ధారించండి',
    'recovery-sign-in': 'మీ CareerScope రికవరీ సైన్-ఇన్ కోడ్',
  },
  hi: {
    'sign-in': 'आपका CareerScope सत्यापन कोड',
    'email-change-current': 'अपना CareerScope ईमेल बदलाव सत्यापित करें',
    'email-change-new': 'अपना CareerScope ईमेल बदलाव सत्यापित करें',
    'recovery-setup': 'अपना CareerScope रिकवरी पता पुष्ट करें',
    'recovery-sign-in': 'आपका CareerScope रिकवरी साइन-इन कोड',
  },
};

/** Fixed email chrome (code label, expiry, footnote) per language. */
const chromeByLocale: Record<
  EmailLocale,
  { codeLabel: string; copyHint: string; footnote: string; expiry: string }
> = {
  en: {
    codeLabel: 'Your verification code',
    copyHint: 'Select the code to copy it.',
    footnote:
      'This code expires in 5 minutes. Never share it with anyone. If you did not request it, you can ignore this email.',
    expiry:
      'It expires in 5 minutes. Never share this code. If you did not request it, ignore this email.',
  },
  te: {
    codeLabel: 'మీ ధృవీకరణ కోడ్',
    copyHint: 'కాపీ చేయడానికి కోడ్‌ను ఎంచుకోండి.',
    footnote:
      'ఈ కోడ్ 5 నిమిషాల్లో ముగుస్తుంది. దీన్ని ఎవరితోనూ పంచుకోకండి. మీరు అభ్యర్థించకపోతే, ఈ ఇమెయిల్‌ను పట్టించుకోకపోవచ్చు.',
    expiry:
      'ఇది 5 నిమిషాల్లో ముగుస్తుంది. ఈ కోడ్‌ను ఎవరితోనూ పంచుకోకండి. మీరు అభ్యర్థించకపోతే, ఈ ఇమెయిల్‌ను పట్టించుకోకండి.',
  },
  hi: {
    codeLabel: 'आपका सत्यापन कोड',
    copyHint: 'कॉपी करने के लिए कोड चुनें।',
    footnote:
      'यह कोड 5 मिनट में समाप्त हो जाता है। इसे किसी के साथ साझा न करें। यदि आपने अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा कर सकते हैं।',
    expiry:
      'यह 5 मिनट में समाप्त हो जाता है। इस कोड को किसी के साथ साझा न करें। यदि आपने अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा करें।',
  },
};

const resendEndpoint = 'https://api.resend.com/emails';

/** One delivery. `idempotencyKey` lets the provider drop a duplicate if a send is retried. */
export type EmailOtpDeliveryMessage = {
  email: string;
  code: string;
  idempotencyKey: string;
  purpose?:
    'sign-in' | 'email-change-current' | 'email-change-new' | 'recovery-setup' | 'recovery-sign-in';
  /** Interface language of the requester; defaults to English. */
  locale?: EmailLocale;
};

/** A code-free notice, such as a new-device sign-in alert or a notification email. */
export type EmailNoticeMessage = {
  email: string;
  subject: string;
  text: string;
  idempotencyKey: string;
  /** Footer explaining why the mail arrived; defaults to the account-security wording. */
  footnote?: string;
  /** BCP-47 language for the HTML shell; defaults to English. */
  language?: string;
};

const noticeSubjectSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[^\r\n]+$/);
const noticeTextSchema = z.string().min(1).max(2000);

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

type EmailLayout = {
  preheader: string;
  heading: string;
  paragraphs: string[];
  code?: string;
  footnote: string;
  logoUrl?: string;
  language?: string;
  codeLabel?: string;
  copyHint?: string;
};

const brandAccent = '#4055d6';
const brandInk = '#111725';
const brandMuted = '#4a5364';

/**
 * The one HTML shell for every CareerScope email. Table layout with inline styles and no web fonts,
 * so it renders the same in mail clients. The logo is an image only when a public HTTPS URL is
 * configured; otherwise the wordmark is text. Every value is escaped here.
 */
function renderEmailHtml({
  preheader,
  heading,
  paragraphs,
  code,
  footnote,
  logoUrl,
  language = 'en',
  codeLabel = 'Your verification code',
  copyHint = 'Select the code to copy it.',
}: EmailLayout): string {
  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" width="168" alt="CareerScope" style="display:block;width:168px;height:auto;margin:0 auto;border:0;outline:none;text-decoration:none">`
    : `<p style="margin:0;font-size:24px;font-weight:700;letter-spacing:-0.2px;color:${brandInk};text-align:center">CareerScope</p>`;
  const paragraphHtml = paragraphs
    .map(
      (text) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:${brandMuted};text-align:center">${escapeHtml(text)}</p>`,
    )
    .join('');
  const codeHtml = code
    ? `<p style="margin:24px 0 8px;font-size:12px;line-height:1.4;color:${brandMuted};text-align:center">${escapeHtml(codeLabel)}</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 auto"><tr><td align="center" style="background:#f3f6ff;border:1px dashed ${brandAccent};border-radius:12px;padding:18px 12px"><span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:${brandInk};user-select:all;-webkit-user-select:all">${escapeHtml(code)}</span></td></tr></table><p style="margin:10px 0 0;font-size:12px;line-height:1.5;color:${brandMuted};text-align:center">${escapeHtml(copyHint)}</p>`
    : '';
  return `<!doctype html><html lang="${escapeHtml(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(heading)}</title></head><body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif"><span style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(preheader)}</span><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6fb"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e8f2;border-radius:16px;overflow:hidden"><tr><td style="height:4px;background:${brandAccent};font-size:0;line-height:0">&nbsp;</td></tr><tr><td style="padding:32px 32px 8px">${logoHtml}</td></tr><tr><td style="padding:20px 32px 32px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${brandInk};text-align:center">${escapeHtml(heading)}</h1>${paragraphHtml}${codeHtml}</td></tr><tr><td style="padding:18px 32px 26px;border-top:1px solid #e3e8f2"><p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;text-align:center">${escapeHtml(footnote)}</p></td></tr></table><p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#94a3b8;text-align:center">CareerScope</p></td></tr></table></body></html>`;
}

/** A mail backend that either sends or throws `EmailOtpProviderError`. Notices are optional. */
export interface EmailOtpProvider {
  send(message: EmailOtpDeliveryMessage): Promise<void>;
  sendNotice?(notice: EmailNoticeMessage): Promise<void>;
}

/** Safe provider failure: carries only whether a retry might succeed, never the response, address or code. */
export class EmailOtpProviderError extends Error {
  constructor(readonly retryable: boolean) {
    super('Email OTP provider request failed');
    this.name = 'EmailOtpProviderError';
  }
}

/** Resend adapter using the official HTTPS email-send endpoint. */
export class ResendEmailOtpProvider implements EmailOtpProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly logoUrl?: string,
  ) {
    if (logoUrl !== undefined && !/^https:\/\/[^\s"<>]+$/.test(logoUrl))
      throw new Error('Invalid email provider configuration');
    if (apiKey.trim().length === 0 || apiKey.length > 512)
      throw new Error('Invalid email provider configuration');
    if (!senderSchema.safeParse(from).success)
      throw new Error('Invalid email provider configuration');
  }

  /**
   * Sends the code with a five-second timeout and one retry. Provider response bodies are never read or
   * surfaced, since they can include recipient data; redirects are refused so the API key cannot be forwarded.
   */
  async send(message: EmailOtpDeliveryMessage): Promise<void> {
    const email = emailSchema.parse(message.email).toLowerCase();
    const code = codeSchema.parse(message.code);
    const idempotencyKey = idempotencyKeySchema.parse(message.idempotencyKey);
    const purpose = message.purpose ?? 'sign-in';
    const locale = emailLocaleSchema.parse(message.locale ?? 'en');
    const copy = locale === 'en' ? copyByPurpose[purpose] : localizedCopy[locale][purpose];
    const subject = locale === 'en' ? subjectByPurpose[purpose] : localizedSubject[locale][purpose];
    const chrome = chromeByLocale[locale];
    const body = JSON.stringify({
      from: this.from,
      to: [email],
      subject,
      text: `${copy.text} ${code}. ${chrome.expiry}`,
      html: renderEmailHtml({
        preheader: copy.text.replace(/ is$/, '.') + ' ' + code,
        heading: subject,
        paragraphs: [copy.intro],
        code,
        logoUrl: this.logoUrl,
        footnote: chrome.footnote,
        language: locale,
        codeLabel: chrome.codeLabel,
        copyHint: chrome.copyHint,
      }),
    });

    await this.post(body, idempotencyKey);
  }

  /**
   * Sends a notice with no code, such as a new-device sign-in alert. The subject and text are fixed,
   * short and escaped, and the caller cannot set the HTML, so a notice cannot carry markup.
   */
  async sendNotice(notice: EmailNoticeMessage): Promise<void> {
    const email = emailSchema.parse(notice.email).toLowerCase();
    const idempotencyKey = idempotencyKeySchema.parse(notice.idempotencyKey);
    const subject = noticeSubjectSchema.parse(notice.subject);
    const text = noticeTextSchema.parse(notice.text);
    const footnote = noticeTextSchema.parse(
      notice.footnote ??
        'You are receiving this security notice because of activity on your CareerScope account. No action is needed unless the activity was not yours. If it was not yours, change your account security settings.',
    );
    const language = z
      .string()
      .regex(/^[a-z]{2}(-[A-Za-z]{2})?$/)
      .parse(notice.language ?? 'en');
    const body = JSON.stringify({
      from: this.from,
      to: [email],
      subject,
      text,
      html: renderEmailHtml({
        preheader: notice.subject,
        heading: notice.subject,
        paragraphs: [notice.text],
        logoUrl: this.logoUrl,
        footnote,
        language,
      }),
    });
    await this.post(body, idempotencyKey);
  }

  /** The bounded retry shared by every send. Reuses the exact body and key on retry. */
  private async post(body: string, idempotencyKey: string): Promise<void> {
    // A single bounded retry is safe because Resend honors Idempotency-Key for
    // the POST /emails operation. Reuse the exact body and key on retry.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetcher(resendEndpoint, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(5_000),
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body,
        });
      } catch {
        // Fetch errors can contain request/response internals. The request body
        // contains both the address and OTP, so expose only a typed safe error.
        if (attempt === 0) continue;
        throw new EmailOtpProviderError(true);
      }

      if (response.ok) return;
      // Do not read or propagate provider response bodies; they may contain
      // recipient or request metadata. 409 is safely retried with the same
      // request key to cover Resend's concurrent-idempotency response.
      const retryable =
        response.status === 408 ||
        response.status === 409 ||
        response.status === 429 ||
        response.status >= 500;
      if (!retryable || attempt === 1) throw new EmailOtpProviderError(retryable);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
