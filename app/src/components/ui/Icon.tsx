import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { useTheme } from '@/hooks/use-theme';

import { ICON_MAP, type IconName } from './icon-map';

type IconProps = {
  name: IconName;
  size?: number;
  color?: string;
};

export function Icon({ name, size = 24, color }: IconProps) {
  const { color: themeColor } = useTheme();
  return (
    <MaterialCommunityIcons
      name={ICON_MAP[name]}
      size={size}
      color={color ?? themeColor.text.primary}
    />
  );
}
