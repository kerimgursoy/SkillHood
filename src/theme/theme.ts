import { Platform, ViewStyle } from 'react-native';

export const colors = {
  primary: '#0D9488',
  primaryDark: '#0F766E',
  primaryDeep: '#115E59',
  primarySoft: '#F0FDFA',
  primaryBorder: '#99F6E4',
  secondary: '#4F46E5',
  secondarySoft: '#EEF2FF',
  secondaryBorder: '#C7D2FE',
  outerBg: '#E9EEF2',
  background: '#F5F7FA',
  surface: '#FFFFFF',
  surfaceSubtle: '#F8FAFC',
  border: '#E2E8F0',
  text: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  success: '#15803D',
  successSoft: '#DCFCE7',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
};

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  pill: 999,
};

const cardShadow: ViewStyle =
  Platform.select({
    web: {
      boxShadow: '0 2px 12px rgba(15, 23, 42, 0.05)',
    } as ViewStyle,
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.06,
      shadowRadius: 8,
      elevation: 2,
    },
  }) ?? {};

const elevatedShadow: ViewStyle =
  Platform.select({
    web: {
      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.09)',
    } as ViewStyle,
    default: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.1,
      shadowRadius: 12,
      elevation: 4,
    },
  }) ?? {};

export const shadows = {
  card: cardShadow,
  elevated: elevatedShadow,
};
