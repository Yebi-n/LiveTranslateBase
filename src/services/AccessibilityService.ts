import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import { TextNode } from '../store/useTranslateStore';
import { TranslationService } from './TranslationService';
import { SecurityService } from './SecurityService';

const { AccessibilityModule } = NativeModules;

export type AccessibilityCallback = (nodes: TextNode[]) => void;
export type StatusCallback = (status: 'on' | 'paused') => void;

let eventEmitter: NativeEventEmitter | null = null;

export class AccessibilityService {
  private static nodeListener: ReturnType<NativeEventEmitter['addListener']> | null = null;
  private static securityListener: ReturnType<NativeEventEmitter['addListener']> | null = null;
  private static isTranslating = false;

  static async checkPermission(): Promise<boolean> {
    try {
      if (!AccessibilityModule) return false;
      return await AccessibilityModule.checkPermission();
    } catch {
      return false;
    }
  }

  static openAccessibilitySettings(): void {
    try {
      AccessibilityModule?.openAccessibilitySettings();
    } catch {
      // Settings open is best-effort
    }
  }

  /**
   * Start observing screen text changes.
   * On Android: registers Accessibility Service events.
   * On iOS: creates AXObserver on focused application.
   */
  static async startObserving(
    onNodes: AccessibilityCallback,
    onStatusChange: StatusCallback,
  ): Promise<void> {
    if (!AccessibilityModule) {
      throw new Error('AccessibilityModule native bridge not found');
    }

    // Remove any stale listeners before re-registering (prevents duplicates on re-start)
    this.nodeListener?.remove();
    this.securityListener?.remove();
    this.nodeListener = null;
    this.securityListener = null;

    // Set up event emitter for native → JS communication
    if (!eventEmitter) {
      eventEmitter = new NativeEventEmitter(AccessibilityModule);
    }

    // Listen for new text nodes extracted by native side
    // WindowManager 오버레이는 네이티브 파이프라인(translateAndShow)이 담당
    // 여기서는 인앱 미리보기(TranslationOverlay 컴포넌트) 업데이트만 수행
    this.nodeListener = eventEmitter.addListener(
      'onTextNodesExtracted',
      async (rawNodes: TextNode[]) => {
        if (AccessibilityService.isTranslating) return;
        AccessibilityService.isTranslating = true;
        try {
          const translated = await TranslationService.translateBatch(rawNodes);
          onNodes(translated);
        } catch {
          onNodes(rawNodes.map((n) => ({ ...n, translatedText: n.originalText })));
        } finally {
          AccessibilityService.isTranslating = false;
        }
      },
    );

    // Listen for security events (sensitive app detected / left)
    this.securityListener = eventEmitter.addListener(
      'onSecurityStatusChanged',
      (event: { status: 'paused' | 'on'; reason?: string }) => {
        onStatusChange(event.status);
      },
    );

    // Start native observation
    if (Platform.OS === 'ios') {
      await AccessibilityModule.startObserving();
    } else {
      await AccessibilityModule.startObserving();
    }
  }

  static async stopObserving(): Promise<void> {
    this.nodeListener?.remove();
    this.securityListener?.remove();
    this.nodeListener = null;
    this.securityListener = null;

    try {
      AccessibilityModule?.clearOverlay();  // ← 추가
      await AccessibilityModule?.stopObserving();
    } catch {}
  }

  // ── Overlay service (floating button that persists across apps) ──────────

  static async checkOverlayPermission(): Promise<boolean> {
    try {
      return (await AccessibilityModule?.checkOverlayPermission()) ?? false;
    } catch {
      return false;
    }
  }

  static openOverlaySettings(): void {
    try {
      AccessibilityModule?.openOverlaySettings();
    } catch {}
  }

  static async startOverlayService(): Promise<void> {
    await AccessibilityModule?.startOverlayService();
  }

  static updateLanguageSettings(inputLang: string, targetLang: string): void {
    try {
      AccessibilityModule?.updateLanguageSettings(inputLang, targetLang);
    } catch {}
  }

  static async stopOverlayService(): Promise<void> {
    try {
      await AccessibilityModule?.stopOverlayService();
    } catch {}
  }
}
