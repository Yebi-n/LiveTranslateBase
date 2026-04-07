import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  NativeEventEmitter,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import i18n, { SUPPORTED_LANGUAGES } from '../../i18n';
import { AccessibilityService } from '../../services/AccessibilityService';
import { TranslationService } from '../../services/TranslationService';
import { TranslationOverlay } from '../../components/TranslationOverlay';
import { useTranslateStore } from '../../store/useTranslateStore';
import { RootStackParamList, STORAGE_KEY_INPUT_LANG, STORAGE_KEY_OUTPUT_LANG, STORAGE_KEY_APP_LANG } from '../App';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'Main'>;
};

const INPUT_LANGUAGES = [
  { code: 'en',   label: 'English' },
  { code: 'ko',   label: '한국어' },
  { code: 'ja',   label: '日本語' },
  { code: 'zh',   label: '中文' },
  { code: 'fr',   label: 'Français' },
  { code: 'de',   label: 'Deutsch' },
  { code: 'es',   label: 'Español' },
];

const OUTPUT_LANGUAGES = [
  { code: 'ko',  label: '한국어' },
  { code: 'en',  label: 'English' },
  { code: 'ja',  label: '日本語' },
  { code: 'zh',  label: '中文' },
  { code: 'fr',  label: 'Français' },
  { code: 'de',  label: 'Deutsch' },
  { code: 'es',  label: 'Español' },
];

type PickerTarget = 'input' | 'output' | 'appLang' | null;

export const HomeScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const {
    status, setStatus,
    inputLanguage, setInputLanguage,
    targetLanguage, setTargetLanguage,
    translatedNodes, setTranslatedNodes, clearNodes,
  } = useTranslateStore();

  const isObserving = useRef(false);
  const [overlayActive, setOverlayActive] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [appLangCode, setAppLangCode] = useState(i18n.language);

  // Keep TranslationService in sync with store
  useEffect(() => {
    TranslationService.setTargetLanguage(targetLanguage);
    TranslationService.setInputLanguage(inputLanguage);
  }, [targetLanguage, inputLanguage]);

  // Listen for toggle events from the native floating button
  useEffect(() => {
    const { AccessibilityModule } = NativeModules;
    if (!AccessibilityModule) return;
    const emitter = new NativeEventEmitter(AccessibilityModule);
    const sub = emitter.addListener('onTranslateStatusChanged', (value: string) => {
      if (value === 'on') setStatus('on');
      else { setStatus('off'); clearNodes(); }
    });
    return () => sub.remove();
  }, [setStatus, clearNodes]);

  const startSession = useCallback(async () => {
    const hasAX = await AccessibilityService.checkPermission();
    if (!hasAX) { navigation.push('Permission'); return; }

    const hasOverlay = await AccessibilityService.checkOverlayPermission();
    if (!hasOverlay) {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Please grant "Display over other apps" permission', ToastAndroid.LONG);
      }
      AccessibilityService.openOverlaySettings();
      return;
    }

    try {
      await AccessibilityService.startOverlayService();
      setOverlayActive(true);

      isObserving.current = true;
      await AccessibilityService.startObserving(
        (nodes) => { if (isObserving.current) setTranslatedNodes(nodes); },
        (securityStatus) => {
          if (securityStatus === 'paused') {
            setStatus('paused');
            clearNodes();
          } else {
            setStatus('on');
          }
        },
      );
    } catch {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Could not start — check Accessibility permission', ToastAndroid.SHORT);
      }
    }
  }, [navigation, setStatus, setTranslatedNodes, clearNodes]);

  const stopSession = useCallback(async () => {
    isObserving.current = false;
    setOverlayActive(false);
    setStatus('off');
    clearNodes();
    await AccessibilityService.stopObserving();
    await AccessibilityService.stopOverlayService();
  }, [setStatus, clearNodes]);

  useEffect(() => {
    return () => {
      if (isObserving.current) {
        isObserving.current = false;
        AccessibilityService.stopObserving();
      }
    };
  }, []);

  // Language change handlers
  const handleInputLangChange = useCallback(async (code: string) => {
    setInputLanguage(code);
    TranslationService.setInputLanguage(code);
    await AsyncStorage.setItem(STORAGE_KEY_INPUT_LANG, code);
    AccessibilityService.updateLanguageSettings(code, targetLanguage);
    setPickerTarget(null);
  }, [setInputLanguage, targetLanguage]);

  const handleOutputLangChange = useCallback(async (code: string) => {
    setTargetLanguage(code);
    TranslationService.setTargetLanguage(code);
    await AsyncStorage.setItem(STORAGE_KEY_OUTPUT_LANG, code);
    AccessibilityService.updateLanguageSettings(inputLanguage, code);
    setPickerTarget(null);
  }, [setTargetLanguage, inputLanguage]);

  const handleAppLangChange = useCallback(async (code: string) => {
    setAppLangCode(code);
    i18n.changeLanguage(code);
    await AsyncStorage.setItem(STORAGE_KEY_APP_LANG, code);
    setPickerTarget(null);
  }, []);

  const inputLangLabel = INPUT_LANGUAGES.find(l => l.code === inputLanguage)?.label ?? inputLanguage;

  const outputLangLabel = OUTPUT_LANGUAGES.find(l => l.code === targetLanguage)?.label ?? targetLanguage;
  const appLangLabel    = SUPPORTED_LANGUAGES.find(l => l.code === appLangCode)?.label ?? appLangCode;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Status bar */}
        <StatusIndicator status={status} />

        {/* Overlay control card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Translation Overlay</Text>
          <Text style={styles.cardDesc}>
            {overlayActive ? t('overlay_active') : t('overlay_inactive')}
          </Text>
          {overlayActive ? (
            <TouchableOpacity style={styles.btnStop} onPress={stopSession}>
              <Text style={styles.btnText}>{t('stop_translation')}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.btnStart} onPress={startSession}>
              <Text style={styles.btnText}>{t('start_translation')}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Language settings card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('language_settings')}</Text>

          <LangRow
            label={t('input_language')}
            value={inputLangLabel}
            onPress={() => setPickerTarget('input')}
          />
          <LangRow
            label={t('output_language')}
            value={outputLangLabel}
            onPress={() => setPickerTarget('output')}
          />
          <LangRow
            label={t('app_language')}
            value={appLangLabel}
            onPress={() => setPickerTarget('appLang')}
            last
          />
        </View>
      </ScrollView>

      {/* In-app translation overlay */}
      <TranslationOverlay nodes={translatedNodes} />

      {/* Language picker modal */}
      <Modal
        visible={pickerTarget !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerTarget(null)}
      >
        <TouchableOpacity style={styles.modalBackdrop} onPress={() => setPickerTarget(null)} activeOpacity={1}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>{t('select_language')}</Text>
            <ScrollView>
              {pickerTarget === 'input' && INPUT_LANGUAGES.map(lang => (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.modalItem, inputLanguage === lang.code && styles.modalItemActive]}
                  onPress={() => handleInputLangChange(lang.code)}
                >
                  <Text style={[styles.modalItemText, inputLanguage === lang.code && styles.modalItemTextActive]}>
                    {lang.label}
                  </Text>
                </TouchableOpacity>
              ))}
              {pickerTarget === 'output' && OUTPUT_LANGUAGES.map(lang => (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.modalItem, targetLanguage === lang.code && styles.modalItemActive]}
                  onPress={() => handleOutputLangChange(lang.code)}
                >
                  <Text style={[styles.modalItemText, targetLanguage === lang.code && styles.modalItemTextActive]}>
                    {lang.label}
                  </Text>
                </TouchableOpacity>
              ))}
              {pickerTarget === 'appLang' && SUPPORTED_LANGUAGES.map(lang => (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.modalItem, appLangCode === lang.code && styles.modalItemActive]}
                  onPress={() => handleAppLangChange(lang.code)}
                >
                  <Text style={[styles.modalItemText, appLangCode === lang.code && styles.modalItemTextActive]}>
                    {lang.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

// ── Sub-components ──────────────────────────────────────────────────────────

const StatusIndicator: React.FC<{ status: string }> = ({ status }) => {
  const { t } = useTranslation();
  const messages: Record<string, string> = {
    off:    t('status_off'),
    on:     t('status_on'),
    paused: t('status_paused'),
  };
  const colors: Record<string, string> = {
    off:    '#94A3B8',
    on:     '#2563EB',
    paused: '#DC2626',
  };
  return (
    <View style={[styles.statusBar, { borderLeftColor: colors[status] ?? '#94A3B8' }]}>
      <Text style={[styles.statusText, { color: colors[status] ?? '#94A3B8' }]}>
        {messages[status] ?? ''}
      </Text>
    </View>
  );
};

const LangRow: React.FC<{
  label: string;
  value: string;
  onPress: () => void;
  last?: boolean;
}> = ({ label, value, onPress, last }) => (
  <TouchableOpacity
    style={[styles.langRow, !last && styles.langRowBorder]}
    onPress={onPress}
  >
    <Text style={styles.langRowLabel}>{label}</Text>
    <View style={styles.langRowRight}>
      <Text style={styles.langRowValue}>{value}</Text>
      <Text style={styles.langRowChevron}>›</Text>
    </View>
  </TouchableOpacity>
);

// ── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scroll: { padding: 16, paddingBottom: 32 },
  statusBar: {
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFF',
    borderRadius: 10,
    borderLeftWidth: 4,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },
  statusText: { fontSize: 14, fontWeight: '600' },
  card: {
    marginBottom: 12,
    padding: 18,
    backgroundColor: '#FFF',
    borderRadius: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B', marginBottom: 6 },
  cardDesc:  { fontSize: 13, color: '#64748B', lineHeight: 19, marginBottom: 16 },
  btnStart: { backgroundColor: '#2563EB', borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  btnStop:  { backgroundColor: '#DC2626', borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  btnText:  { color: '#FFF', fontSize: 15, fontWeight: '700' },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  langRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E2E8F0' },
  langRowLabel:   { fontSize: 14, color: '#374151', fontWeight: '500' },
  langRowRight:   { flexDirection: 'row', alignItems: 'center', gap: 4 },
  langRowValue:   { fontSize: 14, color: '#2563EB', fontWeight: '600' },
  langRowChevron: { fontSize: 18, color: '#94A3B8', marginTop: -1 },
  // Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 16,
    paddingBottom: 40,
    maxHeight: '60%',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    textAlign: 'center',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
    marginBottom: 4,
  },
  modalItem: { paddingVertical: 14, paddingHorizontal: 24 },
  modalItemActive: { backgroundColor: '#EFF6FF' },
  modalItemText: { fontSize: 15, color: '#374151' },
  modalItemTextActive: { color: '#2563EB', fontWeight: '700' },
});
