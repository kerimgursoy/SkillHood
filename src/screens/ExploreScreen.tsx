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
import { categoryColor, colors, radius, shadows, spacing, fonts } from '../theme/theme';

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

  const renderCard = ({ item, index }: { item: SkillListing; index: number }) => {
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
        {/* decorative tape strip, like a note pinned to the board */}
        <View
          pointerEvents="none"
          style={[styles.tape, { left: `${30 + ((index * 23) % 40)}%`, backgroundColor: index % 2 ? colors.live : colors.pink }]}
        />
        <View style={styles.cardHeader}>
          <View style={styles.badgeGroup}>
            <View style={[styles.typeBadge, isLive ? styles.liveBadge : styles.serviceBadge]}>
              <Ionicons
                name={isLive ? 'videocam' : 'briefcase'}
                size={12}
                color={isLive ? colors.ink : colors.onInk}
              />
              <Text style={[styles.typeText, isLive ? styles.liveText : styles.serviceText]}>
                {isLive ? 'Live Session' : 'Service Task'}
              </Text>
            </View>
            <View style={styles.catTag}>
              <Ionicons name={catIcon} size={11} color={categoryColor(category?.name)} />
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
              <Ionicons name="star" size={12} color={colors.ink} />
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
            { key: 'LIVE', label: 'Live sessions' },
            { key: 'SERVICE', label: 'Service tasks' },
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
              color={categoryFilter === 'ALL' ? colors.onInk : colors.textMuted}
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
                  color={active ? colors.onInk : categoryColor(cat.name)}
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
  bannerText: { fontFamily: fonts.bodySemi, color: colors.success, fontSize: 13, flex: 1 },
  topControls: {
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
  },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
  },
  searchInput: { fontFamily: fonts.body, flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  addBtnText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    fontSize: 13,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  filterRow: {
    flexDirection: 'row',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  chip: { flex: 1, alignItems: 'center', paddingVertical: 9 },
  chipActive: { backgroundColor: colors.ink },
  chipText: { fontFamily: fonts.bodyHeavy, fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.onInk },
  catRow: { gap: 8 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
  },
  catChipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  catText: { fontFamily: fonts.monoBold, fontSize: 12, color: colors.text, textTransform: 'uppercase' },
  catTextActive: { fontFamily: fonts.monoBold, color: colors.onInk },
  listContent: { padding: spacing.md, paddingTop: 18, gap: 18, flexGrow: 1 },
  countHeader: { fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginBottom: -4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 2,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 8,
    ...shadows.card,
  },
  tape: {
    position: 'absolute',
    top: -9,
    width: 58,
    height: 16,
    opacity: 0.85,
    transform: [{ rotate: '-3deg' }],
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
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 2,
    borderWidth: 2.5,
    borderColor: colors.border,
  },
  liveBadge: { backgroundColor: colors.live },
  serviceBadge: { backgroundColor: colors.ink },
  typeText: { fontFamily: fonts.monoBold, fontSize: 11, textTransform: 'uppercase' },
  liveText: { color: colors.ink },
  serviceText: { color: colors.onInk },
  catTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  catTagText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.textSecondary },
  pricePill: { paddingLeft: 6 },
  price: { fontFamily: fonts.monoBold, fontSize: 15, color: colors.text },
  cardTitle: { fontFamily: fonts.bodyHeavy, fontSize: 18, color: colors.text, lineHeight: 22 },
  cardDesc: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  providerChip: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  providerName: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.text },
  tierMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
  footerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 2,
  },
  ratingText: { fontFamily: fonts.monoBold, fontSize: 12, color: colors.text },
  emptyWrap: { alignItems: 'center', marginTop: 48, gap: 8, paddingHorizontal: spacing.lg },
  empty: { fontFamily: fonts.body, textAlign: 'center', color: colors.textMuted, fontSize: 14 },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.danger,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  errorText: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13 },
  errorRetry: { fontFamily: fonts.bodyBold, color: colors.danger, fontSize: 12, marginTop: 4 },
});
