import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { avatarColor, colors, fonts } from '../theme/theme';
import { resolveUploadUrl } from '../utils/fileUpload';

interface Props {
  uri?: string | null;
  name?: string;
  size?: number;
}

/** Circular user avatar that shows a photo when available, or the initial on the person's own colour. */
export const Avatar: React.FC<Props> = ({ uri, name = '?', size = 36 }) => {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const resolvedUri = resolveUploadUrl(uri);
  const failed = Boolean(resolvedUri && failedUri === resolvedUri);

  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const radiusStyle = { width: size, height: size, borderRadius: size / 2 };

  if (resolvedUri && !failed) {
    return (
      <Image
        source={{ uri: resolvedUri }}
        style={[styles.image, radiusStyle]}
        onError={() => setFailedUri(resolvedUri)}
        accessibilityLabel={`${name}'s profile picture`}
      />
    );
  }

  return (
    <View style={[styles.fallback, radiusStyle, { backgroundColor: avatarColor(name) }]}>
      <Text style={[styles.initial, { fontSize: Math.round(size * 0.42) }]}>{initial}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  image: {
    backgroundColor: colors.border,
  },
  fallback: {
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { fontFamily: fonts.bodyHeavy,
    color: colors.ink,
  },
});
