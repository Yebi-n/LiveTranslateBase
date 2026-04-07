import React, { useMemo } from 'react';
import { Dimensions, StyleSheet, Text, View } from 'react-native';
import { TextNode } from '../store/useTranslateStore';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

// Hard cap on overlay nodes to protect performance on low-end devices
const MAX_OVERLAY_NODES = 30;

// Minimum font size for readability (multilingual text can be longer)
const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 18;

interface TranslationOverlayProps {
  nodes: TextNode[];
}

export const TranslationOverlay: React.FC<TranslationOverlayProps> = ({ nodes }) => {
  // Limit and filter: skip nodes with no translation or same as original
  const visibleNodes = useMemo(
    () =>
      nodes
        .filter(
          (n) =>
            n.translatedText &&
            n.translatedText !== n.originalText &&
            n.bounds.width > 0 &&
            n.bounds.height > 0,
        )
        .slice(0, MAX_OVERLAY_NODES),
    [nodes],
  );

  if (visibleNodes.length === 0) return null;

  return (
    // pointerEvents="none" is critical: touches pass through to the app below
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {visibleNodes.map((node, index) => (
        <OverlayLabel key={`${node.id}-${index}`} node={node} />
      ))}
    </View>
  );
};

const OverlayLabel: React.FC<{ node: TextNode }> = ({ node }) => {
  const { bounds, translatedText, textSize } = node;

  // Clamp position so overlay never goes outside screen bounds
  const clampedLeft = Math.max(0, Math.min(bounds.x, SCREEN_W - bounds.width));
  const clampedTop = Math.max(0, Math.min(bounds.y, SCREEN_H - bounds.height));
  const clampedWidth = Math.min(bounds.width, SCREEN_W - clampedLeft);

  // Font size: scale from original but clamp between min/max
  const fontSize = Math.max(MIN_FONT_SIZE, Math.min(textSize * 0.9, MAX_FONT_SIZE));

  return (
    <View
      style={[
        styles.overlayBox,
        {
          left: clampedLeft,
          top: clampedTop,
          width: clampedWidth,
          minHeight: bounds.height,
        },
      ]}
      accessibilityElementsHidden // Hide from screen readers (VoiceOver/TalkBack)
      importantForAccessibility="no-hide-descendants"
    >
      <Text
        style={[styles.overlayText, { fontSize }]}
        numberOfLines={3}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        ellipsizeMode="tail"
      >
        {translatedText}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayBox: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    // Ensure overlay doesn't block gestures
    // (enforced by parent pointerEvents="none")
  },
  overlayText: {
    color: '#FFFFFF',
    fontWeight: '500',
    lineHeight: 18,
    // Prevents text from blowing out on long-form languages (German, Finnish, etc.)
    flexShrink: 1,
  },
});
