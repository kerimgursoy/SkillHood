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
import { CreateListingModal, ListingDetailModal } from '../components/ExploreModals';
import { ExchangeType, SkillListing } from '../types/models';
import { colors, radius, spacing } from '../theme/theme';

type TypeFilter = 'ALL' | ExchangeType;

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

    return (
      <Pressable style={styles.card} onPress={() => setSelectedListing(item)}>
        <View style={styles.cardHeader}>
          <View style={[styles.typeBadge, isLive ? styles.liveBadge : styles.serviceBadge]}>
            <Text style={[styles.typeText, isLive ? styles.liveText : styles.serviceText]}>
              {isLive ? 'LIVE SESSION' : 'SERVICE TASK'}
            </Text>
          </View>
          <Text style={styles.price}>{valuation.total_credits.toFixed(2)} CR</Text>
        </View>

        <Text style={styles.cardTitle}>{item.title}</Text>
        <Text style={styles.cardDesc} numberOfLines={2}>
          {item.description}
        </Text>

        <View style={styles.cardFooter}>
          <Text style={styles.metaText}>
            @{provider?.username ?? 'unknown'} • ★ {provider?.reputation_score?.toFixed(1) ?? '–'}
          </Text>
          <Text style={styles.categoryText}>
            {category?.name} • {item.tier_level}
          </Text>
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
              placeholder="Search skills, categories..."
              value={search}
              onChangeText={setSearch}
            />
          </View>
          <Pressable style={styles.addBtn} onPress={() => setShowCreate(true)}>
            <Ionicons name="add" size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.filterRow}>
          {(['ALL', 'LIVE', 'SERVICE'] as TypeFilter[]).map((type) => (
            <Pressable
              key={type}
              style={[styles.chip, typeFilter === type && styles.chipActive]}
              onPress={() => setTypeFilter(type)}
            >
              <Text style={[styles.chipText, typeFilter === type && styles.chipTextActive]}>
                {type}
              </Text>
            </Pressable>
          ))}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
          <Pressable
            style={[styles.catChip, categoryFilter === 'ALL' && styles.catChipActive]}
            onPress={() => setCategoryFilter('ALL')}
          >
            <Text style={[styles.catText, categoryFilter === 'ALL' && styles.catTextActive]}>
              All Categories
            </Text>
          </Pressable>
          {categories.map((cat) => (
            <Pressable
              key={cat._id}
              style={[styles.catChip, categoryFilter === cat._id && styles.catChipActive]}
              onPress={() => setCategoryFilter(cat._id)}
            >
              <Text style={[styles.catText, categoryFilter === cat._id && styles.catTextActive]}>
                {cat.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filteredListings}
        keyExtractor={(item) => item._id}
        renderItem={renderCard}
        contentContainerStyle={styles.listContent}
        // Pull down to reload listings from the backend
        refreshControl={
          <RefreshControl refreshing={marketplaceLoading} onRefresh={refreshMarketplace} />
        }
        ListHeaderComponent={
          marketplaceError ? (
            <Pressable style={styles.errorBox} onPress={refreshMarketplace}>
              <Text style={styles.errorText}>{marketplaceError}</Text>
              <Text style={styles.errorRetry}>Tap to retry</Text>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          marketplaceLoading ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
          ) : (
            <Text style={styles.empty}>
              {listings.length === 0
                ? 'No skills listed yet. Tap + to add the first one.'
                : 'No skills match your current filters.'}
            </Text>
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
    backgroundColor: '#DCFCE7',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  bannerText: { color: '#166534', fontSize: 13, fontWeight: '600', flex: 1 },
  topControls: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchRow: { flexDirection: 'row', gap: spacing.sm },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text },
  addBtn: {
    width: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  chipTextActive: { color: '#FFFFFF' },
  catRow: { gap: spacing.sm },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.background,
  },
  catChipActive: { backgroundColor: colors.primarySoft },
  catText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  catTextActive: { color: colors.primary },
  listContent: { padding: spacing.md, gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm },
  liveBadge: { backgroundColor: colors.primarySoft },
  serviceBadge: { backgroundColor: '#CCFBF1' },
  typeText: { fontSize: 11, fontWeight: '800' },
  liveText: { color: colors.primary },
  serviceText: { color: colors.secondary },
  price: { fontSize: 16, fontWeight: '800', color: colors.text },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  cardDesc: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  metaText: { fontSize: 12, fontWeight: '600', color: colors.text },
  categoryText: { fontSize: 12, color: colors.textMuted },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 40 },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: { color: colors.danger, fontSize: 13, fontWeight: '500' },
  errorRetry: { color: colors.danger, fontSize: 12, marginTop: 4, fontWeight: '700' },
});