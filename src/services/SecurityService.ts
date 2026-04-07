import { TextNode } from '../store/useTranslateStore';

// Packages that should never be translated (banking, auth, payment)
export const RESTRICTED_PACKAGES = new Set([
  // Korean banking
  'com.kakaobank.channel',
  'com.kbstar.kbbank',
  'com.shinhan.sbanking',
  'com.wooribank.smart.pbplus',
  'com.nh.cashcow',
  'kr.co.citibank.smartbankingkorean',
  // Samsung Pay / Google Pay
  'com.samsung.android.spay',
  'com.google.android.apps.walletnfcrel',
  // Authentication
  'com.google.android.gms',
  'com.android.keyguard',
  // Global banking
  'com.chase.sig.android',
  'com.bofa.acc.ahapp',
  'com.usaa.mobile.android.usaa',
  'com.barclays.android.barclaysmobilebanking',
]);

// iOS bundle IDs that should never be translated
export const RESTRICTED_BUNDLE_IDS = new Set([
  'com.apple.Passbook',          // Apple Wallet
  'com.apple.MobileStore',       // App Store payments
  'com.apple.faceid',
  'com.apple.springboard',       // Lock screen
  'com.kakaobank.channel',
]);

// PII patterns for sanitization before any cloud API call
const PII_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Credit card numbers (major formats)
  { pattern: /\b\d{4}[\s\-]?\d{4}[\s\-]?\d{4}[\s\-]?\d{4}\b/g, replacement: '[CARD]' },
  // Korean resident registration number
  { pattern: /\b\d{6}[\s\-]\d{7}\b/g, replacement: '[KR-ID]' },
  // Korean phone number
  { pattern: /\b01[016789][\s\-]?\d{3,4}[\s\-]?\d{4}\b/g, replacement: '[PHONE]' },
  // International phone
  { pattern: /\+?\d{1,3}[\s\-]?\(?\d{1,4}\)?[\s\-]?\d{3,4}[\s\-]?\d{4}\b/g, replacement: '[PHONE]' },
  // Email
  { pattern: /[\w.+\-]+@[\w\-]+\.[a-z]{2,}/gi, replacement: '[EMAIL]' },
  // Bank account numbers (Korean format)
  { pattern: /\b\d{3,4}[\s\-]\d{2,6}[\s\-]\d{2,6}[\s\-]?\d{0,3}\b/g, replacement: '[ACCOUNT]' },
  // Passwords in visible text (e.g., "Password: abc123")
  { pattern: /(?:password|passwd|pw|비밀번호)\s*[:=]\s*\S+/gi, replacement: '[PASSWORD]' },
];

export class SecurityService {
  /**
   * Remove PII from texts before sending to cloud translation API.
   * Never called when using on-device translation.
   */
  static sanitizeTexts(texts: string[]): string[] {
    return texts.map((text) => {
      let sanitized = text;
      for (const { pattern, replacement } of PII_PATTERNS) {
        sanitized = sanitized.replace(pattern, replacement);
      }
      return sanitized;
    });
  }

  /**
   * Filter out password fields and secure fields from nodes.
   */
  static filterSensitiveNodes(nodes: TextNode[]): TextNode[] {
    return nodes.filter((node) => !node.isPasswordField);
  }

  static isRestrictedPackage(packageName: string): boolean {
    return RESTRICTED_PACKAGES.has(packageName);
  }

  static isRestrictedBundleId(bundleId: string): boolean {
    return RESTRICTED_BUNDLE_IDS.has(bundleId);
  }
}
