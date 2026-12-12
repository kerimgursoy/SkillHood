import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/theme';

interface Props {
  uri?: string | null;
  name?: string;
  size?: number;
}

/** Circular user avatar that shows a photo when available, or a clean initial badge. */
export const Avatar: React.FC<Props> = ({ uri, name = '?', size = 36 }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const radiusStyle = { width: size, height: size, borderRadius: size / 2 };

  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        style={[styles.image, radiusStyle]}
        onError={() => setFailed(true)}
        accessibilityLabel={`${name}'s profile picture`}
      />
    );
  }

  return (
    <View style={[styles.fallback, radiusStyle]}>
      <Text style={[styles.initial, { fontSize: Math.round(size * 0.42) }]}>{initial}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  image: {
    backgroundColor: colors.border,
  },
  fallback: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: {
    fontWeight: '700',
    color: colors.primary,
  },
});
