import { Platform, TextStyle, ViewStyle } from 'react-native';

/**
 * Design D · "Neighbourhood Board": ink on paper. Ink for main actions and selected items,
 * green only for live sessions and money coming in, pink for credits on hold and tape,
 * one colour per skill category.
 * Every key that existed before the redesign is kept, so no screen loses a value.
 */
export const colors = {
  // brand
  primary: '#1B1B18', // main actions and selected chips are ink, as in the mockup
  primaryDark: '#1B1B18',
  primaryDeep: '#1B1B18',
  primarySoft: '#ECE7DA', // quiet secondary buttons (darker paper)
  primaryBorder: '#1B1B18',
  // "service task" and secondary links are ink
  secondary: '#1B1B18',
  secondarySoft: '#ECE7DA',
  secondaryBorder: '#1B1B18',
  // surfaces
  outerBg: '#E7E2D4',
  background: '#F2EEE3', // paper
  surface: '#FFFDF7', // a pinned note
  surfaceSubtle: '#F7F3E8',
  border: '#1B1B18', // ink outlines
  borderSoft: '#CFCABB', // quiet dividers
  // text
  text: '#1B1B18',
  textSecondary: '#3A372F',
  textMuted: '#5E5A50', // 6.4:1 on paper
  // states
  success: '#00703F',
  successSoft: '#D4F0DD',
  warning: '#B3215A', // credits on hold, ratings
  warningSoft: '#FFD6E8',
  danger: '#B42318',
  dangerSoft: '#FBE4E1',
  // design D extras
  ink: '#1B1B18',
  paper: '#F2EEE3',
  live: '#00A05A', // live-session badge (ink text on it)
  pink: '#FF7AB6', // tape, "on hold" tiles (ink text on it)
  onInk: '#F2EEE3',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
};

export const radius = {
  sm: 8, // buttons and inputs
  md: 10,
  lg: 2, // cards are pinned notes: square corners
  pill: 999,
};

/** Font families loaded in App.tsx (files in assets/fonts). */
export const fonts = {
  display: 'ArchivoNarrow_700Bold', // condensed headings
  body: 'Archivo_400Regular',
  bodySemi: 'Archivo_600SemiBold',
  bodyBold: 'Archivo_700Bold',
  bodyHeavy: 'Archivo_800ExtraBold',
  mono: 'IBMPlexMono_500Medium', // prices, receipts, small labels
  monoBold: 'IBMPlexMono_600SemiBold',
};

/** Ready-made text styles for the redesign. */
export const type: Record<'screenTitle' | 'label' | 'price', TextStyle> = {
  screenTitle: { fontFamily: fonts.display, fontSize: 34, textTransform: 'uppercase', color: colors.text },
  label: { fontFamily: fonts.monoBold, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase', color: colors.text },
  price: { fontFamily: fonts.monoBold, fontSize: 15, color: colors.text },
};

// Hard offset "printed" shadow. Android cannot draw a hard shadow, so it relies on the ink border.
const hardShadow = (offset: number): ViewStyle =>
  Platform.select({
    web: { boxShadow: `${offset}px ${offset}px 0 ${colors.ink}` } as ViewStyle,
    ios: {
      shadowColor: colors.ink,
      shadowOffset: { width: offset, height: offset },
      shadowOpacity: 1,
      shadowRadius: 0,
    },
    default: {},
  }) ?? {};

export const shadows = {
  card: hardShadow(4),
  elevated: hardShadow(5),
};

/** One colour per skill category, so a listing's category is visible at a glance. */
const CATEGORY_COLORS: Record<string, string> = {
  programming: '#00843F',
  music: '#E0560E',
  language: '#1F5FD1',
  design: '#6B5BB5',
  gardening: '#7A6A12',
};
const FALLBACK_CATEGORY_COLORS = ['#0E7C86', '#A23B72', '#3D5A80', '#8A5A00'];

export function categoryColor(name?: string): string {
  const key = (name ?? '').trim().toLowerCase();
  if (CATEGORY_COLORS[key]) return CATEGORY_COLORS[key];
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return FALLBACK_CATEGORY_COLORS[h % FALLBACK_CATEGORY_COLORS.length];
}

/** A steady colour per person (same name, same colour), for initial avatars. */
const AVATAR_COLORS = ['#FF7AB6', '#00A05A', '#F08A4B', '#8DB8FF', '#B9A6F2', '#F2C230']; // all readable with ink letters
export function avatarColor(name?: string): string {
  const key = (name ?? '').trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
