import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { colors, radius, spacing } from '../theme/theme';

interface Props {
  title: string;
  onNotificationsPress?: () => void;
  onWalletPress?: () => void;
  onProfilePress?: () => void;
}

export const AppHeader: React.FC<Props> = ({
  title,
  onNotificationsPress,
  onWalletPress,
  onProfilePress,
}) => {
  const { currentUser, unreadCount } = useApp();

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.left}>
          {currentUser && (
            <Pressable
              onPress={onProfilePress}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
            >
              <Avatar uri={currentUser.avatar_url} name={currentUser.username} size={34} />
            </Pressable>
          )}
          <View style={styles.titleBlock}>
            <Text style={styles.brandEyebrow}>SKILLHOOD</Text>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          </View>
        </View>

        <View style={styles.right}>
          {currentUser && (
            <Pressable
              onPress={onWalletPress}
              style={styles.walletPill}
              accessibilityRole="button"
              accessibilityLabel="Open wallet"
            >
              <Ionicons name="wallet" size={14} color={colors.primaryDark} />
              <Text style={styles.walletText}>
                {currentUser.wallet.available_balance.toFixed(1)} CR
              </Text>
            </Pressable>
          )}
          {onNotificationsPress && (
            <Pressable
              onPress={onNotificationsPress}
              hitSlop={8}
              style={styles.bell}
              accessibilityRole="button"
              accessibilityLabel={
                unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'
              }
            >
              <Ionicons
                name={unreadCount > 0 ? 'notifications' : 'notifications-outline'}
                size={20}
                color={unreadCount > 0 ? colors.primaryDark : colors.text}
              />
              {unreadCount > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                </View>
              )}
            </Pressable>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: 10,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  titleBlock: { flex: 1 },
  brandEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: colors.primary,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.3,
  },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  walletText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  bell: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
});
