import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AccessibilityService } from '../../services/AccessibilityService';
import { RootStackParamList, STORAGE_KEY_APP_LANG, STORAGE_KEY_OUTPUT_LANG } from '../App';
import i18n, { SUPPORTED_LANGUAGES } from '../../i18n';

type Props = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'Permission'>;
};

export const PermissionScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [denied, setDenied] = useState(false);
  const [langModalVisible, setLangModalVisible] = useState(false);
  const [currentLang, setCurrentLang] = useState(i18n.language);

  const handleSelectLanguage = useCallback(async (code: string) => {
    await i18n.changeLanguage(code);
    await AsyncStorage.setItem(STORAGE_KEY_APP_LANG, code);
    await AsyncStorage.setItem(STORAGE_KEY_OUTPUT_LANG, code);
    setCurrentLang(code);
    setLangModalVisible(false);
  }, []);

  const STEPS = [
    { icon: '🔍', title: t('permission_step1_title'), desc: t('permission_step1_desc') },
    { icon: '🔒', title: t('permission_step2_title'), desc: t('permission_step2_desc') },
    { icon: '🚫', title: t('permission_step3_title'), desc: t('permission_step3_desc') },
  ];

  // Check permission with retries (system can lag 500ms+ after granting)
  const checkWithRetry = useCallback(async (): Promise<boolean> => {
    for (let i = 0; i < 3; i++) {
      if (i > 0) await new Promise(r => setTimeout(r, 500));
      const granted = await AccessibilityService.checkPermission();
      if (granted) return true;
    }
    return false;
  }, []);

  // Always check when app comes back to foreground (user may have enabled in Settings)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active') {
        setDenied(false);
        const granted = await checkWithRetry();
        if (granted) {
          setChecking(false);
          navigation.replace('Main');
        } else if (checking) {
          // Only show error if we explicitly sent them to settings
          setChecking(false);
          setDenied(true);
        }
      }
    });
    return () => subscription.remove();
  }, [checking, navigation, checkWithRetry]);

  const handleOpenSettings = useCallback(() => {
    setChecking(true);
    setDenied(false);
    AccessibilityService.openAccessibilitySettings();
  }, []);

  const handleCheckPermission = useCallback(async () => {
    setChecking(true);
    setDenied(false);
    const granted = await checkWithRetry();
    setChecking(false);
    if (granted) {
      navigation.replace('Main');
    } else {
      setDenied(true);
    }
  }, [navigation, checkWithRetry]);

  const currentLangLabel = SUPPORTED_LANGUAGES.find(l => l.code === currentLang)?.label ?? currentLang;

  return (
    <View style={styles.container}>
      {/* Language selector button */}
      <TouchableOpacity
        style={styles.langButton}
        onPress={() => setLangModalVisible(true)}
        accessibilityRole="button"
      >
        <Text style={styles.langButtonText}>🌐 {currentLangLabel} ›</Text>
      </TouchableOpacity>

      {/* Language picker modal */}
      <Modal
        visible={langModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setLangModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setLangModalVisible(false)}
        />
        <View style={styles.bottomSheet}>
          <Text style={styles.bottomSheetTitle}>{t('select_language')}</Text>
          <ScrollView>
            {SUPPORTED_LANGUAGES.map(lang => (
              <TouchableOpacity
                key={lang.code}
                style={[styles.langItem, currentLang === lang.code && styles.langItemActive]}
                onPress={() => handleSelectLanguage(lang.code)}
              >
                <Text style={[styles.langItemText, currentLang === lang.code && styles.langItemTextActive]}>
                  {lang.label}
                </Text>
                {currentLang === lang.code && <Text style={styles.langCheckmark}>✓</Text>}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>

      {/* Header */}
      <Text style={styles.title}>{t('permission_title')}</Text>
      <Text style={styles.subtitle}>{t('permission_desc')}</Text>

      {/* Explanation steps */}
      <View style={styles.stepsContainer}>
        {STEPS.map((step, i) => (
          <View key={i} style={styles.step}>
            <Text style={styles.stepIcon}>{step.icon}</Text>
            <View style={styles.stepText}>
              <Text style={styles.stepTitle}>{step.title}</Text>
              <Text style={styles.stepDesc}>{step.desc}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* Privacy note */}
      <View style={styles.privacyBox}>
        <Text style={styles.privacyText}>
          🛡️ <Text style={styles.privacyBold}>{t('privacy_note')}</Text>
          {'\n'}{t('privacy_detail')}
        </Text>
      </View>

      {/* CTA */}
      {!checking ? (
        <>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={handleOpenSettings}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>{t('open_settings')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handleCheckPermission}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryButtonText}>{t('already_enabled')}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <View style={styles.checkingContainer}>
          <ActivityIndicator color="#2563EB" />
          <Text style={styles.checkingText}>{t('permission_waiting')}</Text>
        </View>
      )}

      {denied && (
        <Text style={styles.errorText}>{t('permission_not_found')}</Text>
      )}

      <Text style={styles.instructionText}>
        {Platform.OS === 'android' ? t('permission_instruction') : 'Settings → Accessibility → LiveTranslate → Turn On'}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 24,
    paddingTop: 48,
    paddingBottom: 32,
  },
  langButton: {
    alignSelf: 'flex-end',
    marginBottom: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#EFF6FF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  langButtonText: {
    fontSize: 13,
    color: '#2563EB',
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  bottomSheet: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 20,
    paddingBottom: 32,
    paddingHorizontal: 24,
    maxHeight: '60%',
  },
  bottomSheetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 16,
  },
  langItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  langItemActive: {
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  langItemText: {
    fontSize: 15,
    color: '#374151',
  },
  langItemTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  langCheckmark: {
    fontSize: 16,
    color: '#2563EB',
    fontWeight: '700',
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#475569',
    lineHeight: 24,
    marginBottom: 32,
  },
  stepsContainer: {
    gap: 20,
    marginBottom: 28,
  },
  step: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'flex-start',
  },
  stepIcon: {
    fontSize: 26,
    marginTop: 2,
  },
  stepText: {
    flex: 1,
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  stepDesc: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 20,
  },
  privacyBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 28,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  privacyText: {
    fontSize: 13,
    color: '#1E40AF',
    lineHeight: 20,
  },
  privacyBold: {
    fontWeight: '700',
  },
  primaryButton: {
    backgroundColor: '#2563EB',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 12,
  },
  primaryButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
  },
  secondaryButton: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  secondaryButtonText: {
    color: '#2563EB',
    fontSize: 15,
    fontWeight: '600',
  },
  checkingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 16,
  },
  checkingText: {
    color: '#475569',
    fontSize: 15,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  instructionText: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 16,
    fontFamily: 'monospace',
  },
});
