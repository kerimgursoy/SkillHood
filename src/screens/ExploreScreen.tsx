import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Avatar } from '../components/Avatar';
import { CreateListingModal, ListingDetailModal } from '../components/ExploreModals';
import { ExchangeType, SkillListing, SkillTier } from '../types/models';
import { colors, radius, shadows, spacing } from '../theme/theme';

type TypeFilter = 'ALL' | ExchangeType;
type IconName = React.ComponentProps<typeof Ionicons>['name'];

const CATEGORY_ICONS: Record<string, IconName> = {
  Programming: 'code-slash-outline',
  Music: 'musical-notes-outline',
  Gardening: 'leaf-outline',
  Design: 'color-palette-outline',
  Language: 'chatbubbles-outline',
};

const TIER_LABEL: Record<SkillTier, string> = {
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  ADVANCED: 'Advanced',
};

export const ExploreScreen: React.FC = () => {
  const {
    listings,
    categories,
    users,
    getListingValuation,
    marketplaceLoading,
    marketplaceError,
    refreshMarketplace,
  } = useApp();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [selectedListing, setSelectedListing] = useState<SkillListing | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const filteredListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listings.filter((item) => {
      if (!item.is_active) return false;
      if (typeFilter !== 'ALL' && item.exchange_type !== typeFilter) return false;
      if (categoryFilter !== 'ALL' && item.category_id !== categoryFilter) return false;
      if (!q) return true;
      const catName = categories.find((c) => c._id === item.category_id)?.name.toLowerCase() ?? '';
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        catName.includes(q)
      );
    });
  }, [listings, categories, search, typeFilter, categoryFilter]);

  const showToast = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner((cur) => (cur === msg ? null : cur)), 4000);
  };

  const renderCard = ({ item }: { item: SkillListing }) => {
    const provider = users.find((u) => u._id === item.user_id);
    const category = categories.find((c) => c._id === item.category_id);
    const valuation = getListingValuation(item);
    const isLive = item.exchange_type === 'LIVE';
    const catIcon = (category && CATEGORY_ICONS[category.name]) ?? 'sparkles-outline';

    return (
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
        onPress={() => setSelectedListing(item)}
      >
        <View style={styles.cardHeader}>
          <View style={styles.badgeGroup}>
            <View style={[styles.typeBadge, isLive ? styles.liveBadge : styles.serviceBadge]}>
              <Ionicons
                name={isLive ? 'videocam' : 'briefcase'}
                size={12}
                color={isLive ? colors.primaryDark : colors.secondary}
              />
              <Text style={[styles.typeText, isLive ? styles.liveText : styles.serviceText]}>
                {isLive ? 'Live Session' : 'Service Task'}
              </Text>
            </View>
            <View style={styles.catTag}>
              <Ionicons name={catIcon} size={11} color={colors.textMuted} />
              <Text style={styles.catTagText}>{category?.name ?? 'Skill'}</Text>
            </View>
          </View>

          <View style={styles.pricePill}>
            <Text style={styles.price}>{valuation.total_credits.toFixed(2)} CR</Text>
          </View>
        </View>

        <Text style={styles.cardTitle}>{item.title}</Text>
        <Text style={styles.cardDesc} numberOfLines={2}>
          {item.description}
        </Text>

        <View style={styles.cardFooter}>
          <View style={styles.providerChip}>
            <Avatar uri={provider?.avatar_url} name={provider?.username ?? '?'} size={28} />
            <View>
              <Text style={styles.providerName}>@{provider?.username ?? 'unknown'}</Text>
              <Text style={styles.tierMeta}>{TIER_LABEL[item.tier_level]}</Text>
            </View>
          </View>

          <View style={styles.footerRight}>
            <View style={styles.ratingBadge}>
              <Ionicons name="star" size={12} color={colors.warning} />
              <Text style={styles.ratingText}>
                {provider?.reputation_score?.toFixed(1) ?? '4.0'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      {banner && (
        <View style={styles.banner}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.bannerText}>{banner}</Text>
        </View>
      )}

      <View style={styles.topControls}>
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={18} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search skills, topics..."
              placeholderTextColor={colors.textMuted}
              value={search}
              onChangeText={setSearch}
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={colors.textMuted} />
              </Pressable>
            )}
          </View>
          <Pressable style={styles.addBtn} onPress={() => setShowCreate(true)}>
            <Ionicons name="add" size={18} color="#FFFFFF" />
            <Text style={styles.addBtnText}>Offer</Text>
          </Pressable>
        </View>

        <View style={styles.filterRow}>
          {([
            { key: 'ALL', label: 'All' },
            { key: 'LIVE', label: 'Live 1-on-1' },
            { key: 'SERVICE', label: 'Service Tasks' },
          ] as { key: TypeFilter; label: string }[]).map((opt) => (
            <Pressable
              key={opt.key}
              style={[styles.chip, typeFilter === opt.key && styles.chipActive]}
              onPress={() => setTypeFilter(opt.key)}
            >
              <Text style={[styles.chipText, typeFilter === opt.key && styles.chipTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
          <Pressable
            style={[styles.catChip, categoryFilter === 'ALL' && styles.catChipActive]}
            onPress={() => setCategoryFilter('ALL')}
          >
            <Ionicons
              name="apps-outline"
              size={13}
              color={categoryFilter === 'ALL' ? colors.primaryDark : colors.textMuted}
            />
            <Text style={[styles.catText, categoryFilter === 'ALL' && styles.catTextActive]}>
              All Categories
            </Text>
          </Pressable>
          {categories.map((cat) => {
            const active = categoryFilter === cat._id;
            return (
              <Pressable
                key={cat._id}
                style={[styles.catChip, active && styles.catChipActive]}
                onPress={() => setCategoryFilter(cat._id)}
              >
                <Ionicons
                  name={CATEGORY_ICONS[cat.name] ?? 'sparkles-outline'}
                  size={13}
                  color={active ? colors.primaryDark : colors.textMuted}
                />
                <Text style={[styles.catText, active && styles.catTextActive]}>{cat.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={filteredListings}
        keyExtractor={(item) => item._id}
        renderItem={renderCard}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={marketplaceLoading} onRefresh={refreshMarketplace} />
        }
        ListHeaderComponent={
          <>
            {marketplaceError ? (
              <Pressable style={styles.errorBox} onPress={refreshMarketplace}>
                <Text style={styles.errorText}>{marketplaceError}</Text>
                <Text style={styles.errorRetry}>Tap to retry</Text>
              </Pressable>
            ) : null}
            {!marketplaceLoading && filteredListings.length > 0 ? (
              <Text style={styles.countHeader}>
                {filteredListings.length} skill{filteredListings.length === 1 ? '' : 's'} available
              </Text>
            ) : null}
          </>
        }
        ListEmptyComponent={
          marketplaceLoading ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
          ) : (
            <View style={styles.emptyWrap}>
              <Ionicons name="compass-outline" size={38} color={colors.textMuted} />
              <Text style={styles.empty}>
                {listings.length === 0
                  ? 'No skills listed yet. Tap Offer to publish the first one.'
                  : 'No skills match your current filters.'}
              </Text>
            </View>
          )
        }
      />

      <ListingDetailModal
        listing={selectedListing}
        onClose={() => setSelectedListing(null)}
        onSuccess={showToast}
      />
      <CreateListingModal
        visible={showCreate}
        onClose={() => setShowCreate(false)}
        onSuccess={showToast}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  bannerText: { color: colors.success, fontSize: 13, fontWeight: '600', flex: 1 },
  topControls: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    justifyContent: 'center',
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  filterRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipText: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  chipTextActive: { color: '#FFFFFF' },
  catRow: { gap: 8 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  catChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  catText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  catTextActive: { color: colors.primaryDark, fontWeight: '700' },
  listContent: { padding: spacing.md, gap: 12, flexGrow: 1 },
  countHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    marginBottom: -4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
    ...shadows.card,
  },
  cardPressed: { opacity: 0.94, transform: [{ scale: 0.995 }] },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  badgeGroup: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  liveBadge: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder },
  serviceBadge: {
    backgroundColor: colors.secondarySoft,
    borderWidth: 1,
    borderColor: colors.secondaryBorder,
  },
  typeText: { fontSize: 11, fontWeight: '700' },
  liveText: { color: colors.primaryDark },
  serviceText: { color: colors.secondary },
  catTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSubtle,
  },
  catTagText: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  pricePill: {
    backgroundColor: colors.text,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  price: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.text, letterSpacing: -0.2 },
  cardDesc: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  providerChip: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  providerName: { fontSize: 12, fontWeight: '700', color: colors.text },
  tierMeta: { fontSize: 11, color: colors.textMuted },
  footerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  ratingText: { fontSize: 11, fontWeight: '800', color: colors.warning },
  emptyWrap: { alignItems: 'center', marginTop: 48, gap: 8, paddingHorizontal: spacing.lg },
  empty: { textAlign: 'center', color: colors.textMuted, fontSize: 14 },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  errorText: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  errorRetry: { color: colors.danger, fontSize: 12, marginTop: 4, fontWeight: '700' },
});
