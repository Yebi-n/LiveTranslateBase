import { NativeModules, Platform } from 'react-native';
import { TextNode } from '../store/useTranslateStore';
import { SecurityService } from './SecurityService';

const { TranslationModule } = NativeModules;

export interface TranslationResult {
  id: string;
  translatedText: string;
}

export class TranslationService {
  private static targetLanguage: string = 'ko';
  private static inputLanguage: string = 'auto';

  static setTargetLanguage(lang: string) {
    this.targetLanguage = lang;
  }

  static setInputLanguage(lang: string) {
    this.inputLanguage = lang;
  }

  /**
   * Translate a batch of text nodes.
   * Priority: on-device → cloud fallback (text-only, no images/screenshots).
   */
  static async translateBatch(nodes: TextNode[]): Promise<TextNode[]> {
    if (nodes.length === 0) return [];

    // Filter out password/secure fields
    const safeNodes = SecurityService.filterSensitiveNodes(nodes);
    if (safeNodes.length === 0) return nodes;

    const texts = safeNodes.map((n) => n.originalText);

    try {
      // 1st priority: on-device (no network, no data sent)
      const translations = await this.translateOnDevice(texts);
      return this.mergeTranslations(safeNodes, translations);
    } catch {
      try {
        // 2nd priority: cloud API (text only, PII masked)
        const translations = await this.translateWithCloud(texts);
        return this.mergeTranslations(safeNodes, translations);
      } catch {
        // Fallback: return original text unchanged (overlay shows original)
        return nodes;
      }
    }
  }

  private static async translateOnDevice(texts: string[]): Promise<string[]> {
    if (!TranslationModule) {
      throw new Error('TranslationModule not available');
    }

    if (Platform.OS === 'ios') {
      return TranslationModule.translateOnDevice(texts, this.targetLanguage, this.inputLanguage);
    } else {
      // ML Kit: pass inputLanguage so Kotlin can skip auto-detection when user has set one
      return TranslationModule.translateWithMLKit(texts, this.targetLanguage, this.inputLanguage);
    }
  }

  private static async translateWithCloud(texts: string[]): Promise<string[]> {
    // Sanitize PII before sending anything to cloud
    const sanitized = SecurityService.sanitizeTexts(texts);

    const response = await fetch('https://api.livetranslate.app/v1/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // IMPORTANT: Only text is sent. No screenshots, images, or device identifiers.
      body: JSON.stringify({
        texts: sanitized,
        targetLang: this.targetLanguage,
      }),
    });

    if (!response.ok) {
      throw new Error(`Cloud translation failed: ${response.status}`);
    }

    const data = await response.json();
    return data.translations as string[];
  }

  private static mergeTranslations(nodes: TextNode[], translations: string[]): TextNode[] {
    return nodes.map((node, i) => ({
      ...node,
      translatedText: translations[i] ?? node.originalText,
    }));
  }

  /**
   * Detect source language of a sample text (used for auto-detect).
   */
  static async detectLanguage(text: string): Promise<string> {
    try {
      if (!TranslationModule) return 'und';
      return await TranslationModule.detectLanguage(text);
    } catch {
      return 'und';
    }
  }
}
