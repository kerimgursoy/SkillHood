import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme/theme';

/**
 * SkillHood's mark (logo option B, "The hood"): a house outline with two lit windows,
 * one green and one pink, joined by a short line. Two neighbours connected: skill + hood.
 * Drawn with plain Views (no image or SVG library), so it stays sharp at any size.
 * The same drawing is used for the app icon (assets/icon.png).
 */
export const BrandMark: React.FC<{ size?: number }> = ({ size = 84 }) => {
  const stroke = Math.max(3, Math.round(size * 0.06));
  const width = size * 0.8; // house width
  const roofH = width / 2; // a 45° roof
  const side = width / Math.SQRT2; // the roof is the top half of a rotated square
  const bodyH = size * 0.46;
  const win = size * 0.22;

  return (
    <View
      style={{ width: size, height: roofH + bodyH, alignItems: 'center' }}
      accessibilityRole="image"
      accessibilityLabel="SkillHood logo"
    >
      {/* roof: top half of a rotated square, clipped at the eaves */}
      <View style={{ width, height: roofH, overflow: 'hidden', alignItems: 'center' }}>
        <View
          style={{
            width: side,
            height: side,
            marginTop: roofH - side / 2,
            borderWidth: stroke,
            borderColor: colors.border,
            backgroundColor: colors.surface,
            borderRadius: stroke / 2,
            transform: [{ rotate: '45deg' }],
          }}
        />
      </View>
      {/* walls */}
      <View
        style={[
          styles.body,
          {
            width,
            height: bodyH,
            marginTop: -stroke * 0.7,
            borderWidth: stroke,
            borderTopWidth: 0,
            borderBottomLeftRadius: stroke / 2,
            borderBottomRightRadius: stroke / 2,
          },
        ]}
      >
        <View style={[styles.window, { width: win, height: win, borderWidth: stroke * 0.85, backgroundColor: colors.live }]} />
        <View style={{ width: win * 0.45, height: stroke * 0.85, backgroundColor: colors.border }} />
        <View style={[styles.window, { width: win, height: win, borderWidth: stroke * 0.85, backgroundColor: colors.pink }]} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  body: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  window: { borderColor: colors.border },
});
