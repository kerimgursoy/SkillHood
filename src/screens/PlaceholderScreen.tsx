import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors, radius, spacing } from '../theme/theme';

interface Props {
  name: string;
  description: string;
  showLogout?: boolean;
}

export const PlaceholderScreen: React.FC<Props> = ({ name, description, showLogout }) => {
  const { currentUser, logout } = useApp();

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{name}</Text>
      <Text style={styles.desc}>{description}</Text>
      {currentUser && (
        <Text style={styles.meta}>
          Signed in as @{currentUser.username} • Rep Factor: {currentUser.reputation_factor}x
        </Text>
      )}
      {showLogout && (
        <Pressable style={styles.logoutBtn} onPress={logout}>
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  desc: { fontSize: 14, color: colors.textMuted, textAlign: 'center' },
  meta: { fontSize: 13, color: colors.secondary, marginTop: spacing.sm, fontWeight: '600' },
  logoutBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.danger,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  logoutText: { color: '#FFFFFF', fontWeight: '700' },
});