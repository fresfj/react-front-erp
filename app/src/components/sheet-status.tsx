import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FormSheetHeader } from '@/components/form-sheet-header';
import { Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

type Props = {
  title: string;
  tableId: string;
  message?: string;
  loading?: boolean;
  onClose: () => void;
};

export function SheetStatus({ title, tableId, message, loading, onClose }: Props) {
  const { color } = useTheme();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: color.background.neutral }]}>
      <FormSheetHeader title={title} tableId={tableId} onClose={onClose} />
      <View style={styles.body}>
        {loading ? <ActivityIndicator color={color.primary.main} size="large" /> : null}
        {message ? (
          <Text variant="body1" style={{ color: color.text.secondary, textAlign: 'center' }}>
            {message}
          </Text>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  container: {
    flex: 1,
  },
});
