import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
};

// ----------------------------------------------------------------------

export function Sheet({ visible, onClose, title, children }: SheetProps) {
  const { color, recipes } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View
          style={[
            styles.panel,
            {
              borderTopLeftRadius: recipes.sheet.radius,
              borderTopRightRadius: recipes.sheet.radius,
              padding: recipes.sheet.padding,
              paddingBottom: Math.max(insets.bottom, recipes.sheet.padding),
              backgroundColor: color.background.paper,
            },
          ]}
        >
          {title != null && (
            <Text
              style={[
                styles.title,
                { color: color.text.primary },
              ]}
            >
              {title}
            </Text>
          )}

          {children}
        </View>
      </View>
    </Modal>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  panel: {
    width: '100%',
  },
  title: {
    fontFamily: 'PublicSans_600SemiBold',
    fontSize: 16,
    marginBottom: 16,
  },
});
