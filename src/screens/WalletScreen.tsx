import React, { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useApp } from '../context/AppContext';
import { calculateCreditValuation, getTierMultiplier } from '../engine/creditReputation';
import { DashedRule, ValuationBreakdownCard } from '../components/ValuationBreakdownCard';
import { SkillTier, Transaction } from '../types/models';
import { colors, radius, shadows, spacing, fonts } from '../theme/theme';
import { formatDate } from '../utils/datetime';

const DEMAND_PRESETS = [0.7, 1.0, 1.4, 2.0, 3.0]; // 3.0 -> tavan 2.5'e sıkıştırılır
const TIERS: SkillTier[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

export const WalletScreen: React.FC = () => {
  const {
    currentUser,
    users,
    listings,
    categories,
    transactions,
    walletLoading,
    walletError,
    refreshWallet,
  } = useApp();
  const [selectedCategoryId, setSelectedCategoryId] = useState(categories[0]?._id ?? '');
  const [selectedProviderId, setSelectedProviderId] = useState('');
  const [selectedTier, setSelectedTier] = useState<SkillTier>('BEGINNER');
  const [demandOverride, setDemandOverride] = useState<number | null>(null);

  // Simulator offers people who own an active listing (plus you): their real reputation factor
  // arrives with the listing. People known only from transactions would show a default 1.0.
  const providers = useMemo(() => {
    const owners = new Set(listings.filter((l) => l.is_active).map((l) => l.user_id));
    if (currentUser) owners.add(currentUser._id);
    return users.filter((u) => owners.has(u._id) && u.is_active);
  }, [users, listings, currentUser]);

  const activeCategoryId = categories.some((c) => c._id === selectedCategoryId)
    ? selectedCategoryId
    : (categories[0]?._id ?? '');
  const activeProviderId = providers.some((u) => u._id === selectedProviderId)
    ? selectedProviderId
    : (providers[0]?._id ?? '');

  // Reload balance + ledger every time this tab is opened, so it never shows stale numbers.
  useFocusEffect(
    useCallback(() => {
      refreshWallet();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  const selectedCategory = categories.find((c) => c._id === activeCategoryId) ?? categories[0];
  const selectedProvider = providers.find((u) => u._id === activeProviderId) ?? providers[0];

  // Same formula as the server: BaseRate x (SkillValue x Tier) x Demand x Reputation
  const simBreakdown = useMemo(
    () =>
      calculateCreditValuation(
        (selectedCategory?.base_skill_value ?? 1.0) * getTierMultiplier(selectedTier),
        demandOverride ?? selectedCategory?.demand_factor ?? 1.0,
        selectedProvider?.reputation_factor ?? 1.0
      ),
    [selectedCategory, selectedProvider, selectedTier, demandOverride]
  );

  const userTransactions = useMemo(() => {
    if (!currentUser) return [];
    return transactions.filter(
      (t) => t.sender_id === currentUser._id || t.receiver_id === currentUser._id
    );
  }, [transactions, currentUser]);

  // Credits paid out to this user (finished exchanges where they were paid).
  const earned = useMemo(
    () =>
      userTransactions
        .filter((t) => t.receiver_id === currentUser?._id && t.status === 'COMPLETED')
        .reduce((sum, t) => sum + t.amount, 0),
    [userTransactions, currentUser]
  );

  const getUsername = (id: string) => users.find((u) => u._id === id)?.username ?? id;

  // Each transaction is a line on one receipt (design D): who it went to or came from,
  // its type and status, the date, and the amount. Same data as before.
  const renderTx = ({ item, index }: { item: Transaction; index: number }) => {
    const isIncoming = item.receiver_id === currentUser?._id;
    return (
      <View>
        {index > 0 && <DashedRule />}
        <View style={styles.txRow}>
          <View style={[styles.txDot, isIncoming ? styles.txDotIn : styles.txDotOut]}>
            <Text style={[styles.txDotText, isIncoming ? styles.txDotTextIn : styles.txDotTextOut]}>
              {isIncoming ? '+' : '−'}
            </Text>
          </View>
          <View style={styles.txBody}>
            <Text style={styles.txType}>
              {item.exchange_type} · {item.status}
            </Text>
            <Text style={styles.txMeta}>
              @{getUsername(item.sender_id)} → @{getUsername(item.receiver_id)}
            </Text>
            <Text style={styles.txMeta}>{formatDate(item.created_at)}</Text>
          </View>
          <Text style={[styles.txAmount, isIncoming ? styles.creditIn : styles.creditOut]}>
            {isIncoming ? '+' : '−'}
            {item.amount.toFixed(2)}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={walletLoading} onRefresh={refreshWallet} />}
    >
      {walletError && (
        <Pressable style={styles.errorBox} onPress={refreshWallet}>
          <Text style={styles.errorText}>{walletError}</Text>
          <Text style={styles.errorText}>Tap to retry</Text>
        </Pressable>
      )}
      {/* Design D: the balance as a SkillHood card, with on-hold and earned credits beside it. */}
      <View style={styles.walletCard}>
        {/* clipped separately so the card keeps its shadow on iPhone */}
        <View style={styles.walletRingClip} pointerEvents="none">
          <View style={styles.walletRing} />
        </View>
        <Text style={styles.walletCardLabel}>
          SKILLHOOD CARD · @{(currentUser?.username ?? '').toUpperCase()}
        </Text>
        <View>
          <Text style={styles.balanceLabel}>Available</Text>
          <Text style={styles.balanceValue}>
            {(currentUser?.wallet.available_balance ?? 0).toFixed(2)} CR
          </Text>
        </View>
      </View>
      <View style={styles.balanceGrid}>
        <View style={[styles.balanceCard, styles.escrowCard]}>
          <Text style={styles.balanceLabel}>On hold (escrow)</Text>
          <Text style={[styles.tileValue, styles.escrowValue]}>
            {(currentUser?.wallet.escrow_balance ?? 0).toFixed(2)}
          </Text>
        </View>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Earned</Text>
          <Text style={styles.tileValue}>{earned.toFixed(2)}</Text>
        </View>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Receipts</Text>
          <Text style={styles.tileValue}>{userTransactions.length}</Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Receipts · ledger & audit history ({userTransactions.length})</Text>
        <FlatList
          data={userTransactions}
          keyExtractor={(item) => item._id}
          renderItem={renderTx}
          scrollEnabled={false}
          style={userTransactions.length > 0 ? styles.receipt : undefined}
          ListEmptyComponent={<Text style={styles.empty}>No transactions yet.</Text>}
        />
      </View>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Credit Engine Simulator</Text>
        <Text style={styles.hint}>Select category, tier, provider reputation, and demand:</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
          {categories.map((c) => (
            <Pressable
              key={c._id}
              style={[styles.pill, activeCategoryId === c._id && styles.pillActive]}
              onPress={() => {
                setSelectedCategoryId(c._id);
                setDemandOverride(null);
              }}
            >
              <Text style={[styles.pillText, activeCategoryId === c._id && styles.pillTextActive]}>
                {c.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.pillRow}>
          {TIERS.map((t) => (
            <Pressable
              key={t}
              style={[styles.pill, selectedTier === t && styles.pillActive]}
              onPress={() => setSelectedTier(t)}
            >
              <Text style={[styles.pillText, selectedTier === t && styles.pillTextActive]}>
                {t} (x{getTierMultiplier(t)})
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.pillRow}>
          {providers.map((u) => (
            <Pressable
              key={u._id}
              style={[styles.pill, activeProviderId === u._id && styles.pillActive]}
              onPress={() => setSelectedProviderId(u._id)}
            >
              <Text style={[styles.pillText, activeProviderId === u._id && styles.pillTextActive]}>
                @{u.username} ({u.reputation_factor}x)
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.pillRow}>
          {DEMAND_PRESETS.map((d) => {
            const active = (demandOverride ?? selectedCategory?.demand_factor) === d;
            return (
              <Pressable
                key={d}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setDemandOverride(d)}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  Demand {d.toFixed(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ValuationBreakdownCard breakdown={simBreakdown} title="Calculated Formula Output" />
      </View>

    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  errorBox: { backgroundColor: colors.dangerSoft, borderRadius: radius.sm, padding: spacing.md, gap: 4 },
  errorText: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13 },
  content: {
    padding: spacing.md,
    gap: spacing.lg,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  balanceGrid: { flexDirection: 'row', gap: spacing.sm },
  balanceCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 0,
    padding: 12,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 4,
    ...shadows.card,
  },
  availableCard: { backgroundColor: colors.live }, // the green "card"
  escrowCard: { backgroundColor: colors.pink }, // pink always means "on hold"
  balanceLabel: { fontFamily: fonts.monoBold, fontSize: 12, color: colors.ink, textTransform: 'uppercase' },
  balanceValue: {
    fontFamily: fonts.display,
    fontSize: 54,
    color: colors.ink,
    lineHeight: 56,
  },
  escrowValue: { color: colors.ink },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 10,
    ...shadows.card,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 26,
    color: colors.text,
    lineHeight: 28,
    textTransform: 'uppercase',
  },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.textMuted },
  pillTextActive: { color: '#FFFFFF' },
  receipt: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    paddingHorizontal: 14,
  },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  txDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txDotIn: { backgroundColor: colors.live },
  txDotOut: { backgroundColor: colors.pink },
  txDotText: { fontFamily: fonts.monoBold, fontSize: 14, lineHeight: 16 },
  txDotTextIn: { color: colors.ink },
  txDotTextOut: { color: colors.ink },
  txBody: { flex: 1, gap: 1 },
  txType: { fontFamily: fonts.monoBold, fontSize: 12, color: colors.text, textTransform: 'uppercase' },
  txAmount: { fontFamily: fonts.monoBold, fontSize: 15 },
  creditIn: { color: colors.success },
  creditOut: { color: colors.text },
  txMeta: { fontFamily: fonts.mono, fontSize: 12, color: colors.textMuted },
  empty: { fontFamily: fonts.body, color: colors.textMuted, fontSize: 13 },
  tileValue: {
    fontFamily: fonts.display,
    fontSize: 26,
    color: colors.ink,
  },
  walletCard: {
    backgroundColor: colors.live,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 18,
    minHeight: 180,
    justifyContent: 'space-between',
    ...shadows.elevated,
  },
  walletRing: {
    position: 'absolute',
    right: -50,
    bottom: -64,
    width: 160,
    height: 160,
    borderRadius: 80,
    borderWidth: 14,
    borderColor: colors.ink,
    opacity: 0.12,
  },
  walletCardLabel: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.ink,
    letterSpacing: 0.4,
  },
  walletRingClip: {
    borderRadius: 12,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
