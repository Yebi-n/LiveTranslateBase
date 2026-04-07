import '../i18n'; // initialize i18next before anything renders

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from '../i18n';
import { HomeScreen } from './screens/HomeScreen';
import { PermissionScreen } from './screens/PermissionScreen';
import { AccessibilityService } from '../services/AccessibilityService';
import { TranslationService } from '../services/TranslationService';
import { useTranslateStore } from '../store/useTranslateStore';

export type RootStackParamList = {
  Main: undefined;
  Permission: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

const STORAGE_KEY_INPUT_LANG  = 'lt_input_lang';
const STORAGE_KEY_OUTPUT_LANG = 'lt_output_lang';
const STORAGE_KEY_APP_LANG    = 'lt_app_lang';

const App: React.FC = () => {
  const [initialRoute, setInitialRoute] = useState<keyof RootStackParamList | null>(null);
  const { setInputLanguage, setTargetLanguage } = useTranslateStore();

  useEffect(() => {
    async function bootstrap() {
      // Restore saved language preferences
      const [inputLang, outputLang, appLang] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY_INPUT_LANG),
        AsyncStorage.getItem(STORAGE_KEY_OUTPUT_LANG),
        AsyncStorage.getItem(STORAGE_KEY_APP_LANG),
      ]);

      if (inputLang) {
        // 'auto'가 저장돼 있으면 'en'으로 마이그레이션
        const resolvedInput = inputLang === 'auto' ? 'en' : inputLang;
        setInputLanguage(resolvedInput);
        TranslationService.setInputLanguage(resolvedInput);
      }
      if (outputLang) {
        setTargetLanguage(outputLang);
        TranslationService.setTargetLanguage(outputLang);
      }
      if (appLang) {
        i18n.changeLanguage(appLang);
      }

      // Decide initial screen
      const granted = await AccessibilityService.checkPermission();
      setInitialRoute(granted ? 'Main' : 'Permission');
    }

    bootstrap();
  }, [setInputLanguage, setTargetLanguage]);

  if (!initialRoute) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#2563EB" />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <NavigationContainer>
          <Stack.Navigator
            initialRouteName={initialRoute}
            screenOptions={{ headerShown: false }}
          >
            <Stack.Screen name="Permission" component={PermissionScreen} />
            <Stack.Screen name="Main" component={HomeScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
};

export { STORAGE_KEY_INPUT_LANG, STORAGE_KEY_OUTPUT_LANG, STORAGE_KEY_APP_LANG };
export default App;
