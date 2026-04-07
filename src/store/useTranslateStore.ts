import { create } from 'zustand';

export type TranslateStatus = 'off' | 'on' | 'paused';

export interface TextNode {
  id: string;
  originalText: string;
  translatedText: string;
  bounds: { x: number; y: number; width: number; height: number };
  textSize: number;
  isPasswordField: boolean;
}

interface TranslateState {
  status: TranslateStatus;
  inputLanguage: string;   // "auto" | BCP-47 tag
  targetLanguage: string;  // BCP-47 tag
  translatedNodes: TextNode[];
  floatingButtonPosition: { x: number; y: number };

  setStatus: (status: TranslateStatus) => void;
  setInputLanguage: (lang: string) => void;
  setTargetLanguage: (lang: string) => void;
  setTranslatedNodes: (nodes: TextNode[]) => void;
  setFloatingButtonPosition: (pos: { x: number; y: number }) => void;
  clearNodes: () => void;
}

export const useTranslateStore = create<TranslateState>((set) => ({
  status: 'off',
  inputLanguage: 'en',
  targetLanguage: 'ko',
  translatedNodes: [],
  floatingButtonPosition: { x: 0, y: 80 },

  setStatus: (status) => set({ status }),
  setInputLanguage: (lang) => set({ inputLanguage: lang }),
  setTargetLanguage: (lang) => set({ targetLanguage: lang }),
  setTranslatedNodes: (nodes) => set({ translatedNodes: nodes }),
  setFloatingButtonPosition: (pos) => set({ floatingButtonPosition: pos }),
  clearNodes: () => set({ translatedNodes: [] }),
}));
