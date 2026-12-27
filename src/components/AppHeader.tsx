import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { colors, radius, spacing, fonts } from '../theme/theme';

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
      {/* Design D: a small top row (who you are, balance, bell) and the screen title on its
          own line below, so long titles like "What's on the board?" are never cut off. */}
      <View style={styles.container}>
        <View style={styles.topRow}>
          <View style={styles.left}>
            {currentUser && (
              <Pressable
                onPress={onProfilePress}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Open profile"
              >
                <Avatar uri={currentUser.avatar_url} name={currentUser.username} size={30} />
              </Pressable>
            )}
            <Text style={styles.brandEyebrow}>SKILLHOOD</Text>
          </View>

          <View style={styles.right}>
            {currentUser && (
              <Pressable
                onPress={onWalletPress}
                style={styles.walletPill}
                accessibilityRole="button"
                accessibilityLabel="Open wallet"
              >
                <Ionicons name="wallet" size={14} color={colors.onInk} />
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

        <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
          {title}
        </Text>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.background,
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
  },
  container: {
    paddingHorizontal: spacing.md,
    paddingTop: 6,
    paddingBottom: 12,
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  brandEyebrow: { fontFamily: fonts.monoBold,
    fontSize: 10,
    letterSpacing: 1.1,
    color: colors.textMuted,
  },
  title: { fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 34,
    paddingTop: 2,
    color: colors.text,
    textTransform: 'uppercase',
  },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.ink,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  walletText: { fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.onInk,
  },
  bell: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 2,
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
    backgroundColor: colors.pink,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  bellBadgeText: { fontFamily: fonts.monoBold, color: colors.ink, fontSize: 10 },
});
