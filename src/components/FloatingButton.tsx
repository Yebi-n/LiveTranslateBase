import React, { useCallback, useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  GestureResponderEvent,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TranslateStatus, useTranslateStore } from '../store/useTranslateStore';

const BUTTON_SIZE = 52;
const EDGE_SNAP_THRESHOLD = 30; // px from edge to half-hide button
const POSITION_STORAGE_KEY = '@livetranslate_button_pos';

const STATUS_COLORS: Record<TranslateStatus, string> = {
  off: 'rgba(255,255,255,0.92)',
  on: '#2563EB',
  paused: '#DC2626',
};

const STATUS_ICONS: Record<TranslateStatus, string> = {
  off: '🌐',
  on: '✓',
  paused: '⏸',
};

interface FloatingButtonProps {
  onToggle: () => void;
}

export const FloatingButton: React.FC<FloatingButtonProps> = ({ onToggle }) => {
  const { status, floatingButtonPosition, setFloatingButtonPosition } = useTranslateStore();
  const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

  const pan = useRef(new Animated.ValueXY(floatingButtonPosition)).current;
  const currentPos = useRef(floatingButtonPosition);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });

  // Sync pan with stored position on mount
  useEffect(() => {
    AsyncStorage.getItem(POSITION_STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const pos = JSON.parse(raw) as { x: number; y: number };
          pan.setValue(pos);
          currentPos.current = pos;
          setFloatingButtonPosition(pos);
        }
      })
      .catch(() => {});
  }, []);

  const savePosition = useCallback(
    (pos: { x: number; y: number }) => {
      setFloatingButtonPosition(pos);
      AsyncStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(pos)).catch(() => {});
    },
    [setFloatingButtonPosition],
  );

  const snapToEdge = useCallback(
    (x: number, y: number) => {
      // Clamp Y so button stays on screen vertically
      const clampedY = Math.max(0, Math.min(y, SCREEN_H - BUTTON_SIZE));
      // Snap to nearest horizontal edge if within threshold
      let finalX = x;
      if (x < EDGE_SNAP_THRESHOLD) {
        finalX = -(BUTTON_SIZE / 2); // Half-hide on left
      } else if (x > SCREEN_W - BUTTON_SIZE - EDGE_SNAP_THRESHOLD) {
        finalX = SCREEN_W - BUTTON_SIZE / 2; // Half-hide on right
      } else {
        // Keep within screen bounds
        finalX = Math.max(0, Math.min(x, SCREEN_W - BUTTON_SIZE));
      }

      Animated.spring(pan, {
        toValue: { x: finalX, y: clampedY },
        useNativeDriver: false,
        bounciness: 8,
      }).start();

      const newPos = { x: finalX, y: clampedY };
      currentPos.current = newPos;
      savePosition(newPos);
    },
    [SCREEN_H, SCREEN_W, pan, savePosition],
  );

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dx) > 5 || Math.abs(gestureState.dy) > 5,

      onPanResponderGrant: (e: GestureResponderEvent) => {
        isDragging.current = false;
        dragStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        pan.setOffset(currentPos.current);
        pan.setValue({ x: 0, y: 0 });
      },

      onPanResponderMove: (_, gestureState) => {
        if (Math.abs(gestureState.dx) > 5 || Math.abs(gestureState.dy) > 5) {
          isDragging.current = true;
        }
        Animated.event([null, { dx: pan.x, dy: pan.y }], {
          useNativeDriver: false,
        })(_, gestureState);
      },

      onPanResponderRelease: (_, gestureState) => {
        pan.flattenOffset();
        const newX = currentPos.current.x + gestureState.dx;
        const newY = currentPos.current.y + gestureState.dy;
        snapToEdge(newX, newY);
      },
    }),
  ).current;

  const handlePress = useCallback(() => {
    if (!isDragging.current) {
      onToggle();
    }
  }, [onToggle]);

  const bgColor = STATUS_COLORS[status];
  const icon = STATUS_ICONS[status];
  const isActive = status !== 'off';

  return (
    <Animated.View
      style={[styles.container, { transform: pan.getTranslateTransform() }]}
      {...panResponder.panHandlers}
    >
      <TouchableOpacity
        onPress={handlePress}
        activeOpacity={0.8}
        accessibilityLabel={
          status === 'off'
            ? 'Start translation'
            : status === 'on'
              ? 'Stop translation'
              : 'Translation paused — sensitive screen detected'
        }
        accessibilityRole="button"
        style={[
          styles.button,
          { backgroundColor: bgColor },
          isActive && styles.activeShadow,
        ]}
      >
        <Text style={[styles.icon, status !== 'off' && styles.iconActive]}>
          {icon}
        </Text>
      </TouchableOpacity>
      {status === 'paused' && (
        <View style={styles.pausedBadge}>
          <Text style={styles.pausedText}>!</Text>
        </View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    zIndex: 9999,
    elevation: 20,
  },
  button: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 8,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.1)',
  },
  activeShadow: {
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 16,
  },
  icon: {
    fontSize: 22,
  },
  iconActive: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  pausedBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FBBF24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pausedText: {
    color: '#000',
    fontSize: 11,
    fontWeight: '900',
  },
});
