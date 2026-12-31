import { StyleSheet, TouchableOpacity, View } from 'react-native';

import { Text } from '@/components/ui';
import { useDismissFormSheet } from '@/hooks/use-dismiss-form-sheet';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

type Props = {
  title: string;
  tableId?: string;
  onClose?: () => void;
};

export function FormSheetHeader({ title, tableId = '', onClose }: Props) {
  const dismiss = useDismissFormSheet(tableId);
  const { t } = useI18n();
  const { color, tokens } = useTheme();

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: color.background.paper,
          borderBottomColor: color.grey['300'],
          paddingHorizontal: tokens.spacing.unit * 2,
          paddingVertical: tokens.spacing.unit,
        },
      ]}
    >
      <TouchableOpacity
        accessibilityLabel={t('sheet.close')}
        accessibilityRole="button"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        onPress={() => {
          if (onClose) {
            onClose();
            return;
          }
          dismiss();
        }}
        style={[styles.close, { minHeight: tokens.touch.min, minWidth: tokens.touch.min }]}
      >
        <Text variant="body1" style={{ color: color.text.secondary }}>
          {t('sheet.close')}
        </Text>
      </TouchableOpacity>
      <Text
        variant="subtitle1"
        style={[styles.title, { color: color.text.primary }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <View style={{ minWidth: tokens.touch.min, width: tokens.touch.min }} />
    </View>
  );
}

const styles = StyleSheet.create({
  close: {
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  row: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  title: {
    flex: 1,
    fontWeight: '700',
    textAlign: 'center',
  },
});
