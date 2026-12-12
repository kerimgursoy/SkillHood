import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors, radius, spacing } from '../theme/theme';

export const ProfileScreen: React.FC = () => {
  const {
    currentUser,
    listings,
    logout,
    updateProfile,
    toggleListingActive,
    exportUserData,
    deleteAccount,
  } = useApp();

  const [username, setUsername] = useState(currentUser?.username ?? '');
  const [bio, setBio] = useState(currentUser?.bio ?? '');
  const [exportedJson, setExportedJson] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    setUsername(currentUser?.username ?? '');
    setBio(currentUser?.bio ?? '');
  }, [currentUser]);

  const myListings = useMemo(
    () => listings.filter((l) => l.user_id === currentUser?._id),
    [listings, currentUser]
  );

  const showToast = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner((cur) => (cur === msg ? null : cur)), 3500);
  };

  const handleSaveProfile = () => {
    setError(null);
    const res = updateProfile(username, bio);
    if (!res.ok) {
      setError(res.error ?? 'Could not update profile.');
      return;
    }
    showToast('Profile details updated.');
  };

  const handleExport = () => {
    const data = exportUserData();
    if (!data) return;
    setExportedJson(JSON.stringify(data, null, 2));
    showToast('GDPR / KVKK data archive generated.');
  };

  const [deleting, setDeleting] = useState(false);

  const handleDeleteAccount = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    if (deleting) return;
    setError(null);
    setDeleting(true);
    const res = await deleteAccount();
    // On success the app returns to the login screen, so only handle failure here.
    if (!res.ok) {
      setError(res.error ?? 'Could not delete account.');
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {banner && (
        <View style={styles.banner}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.bannerText}>{banner}</Text>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Account & Reputation</Text>
        <Text style={styles.meta}>Email: {currentUser?.email}</Text>
        <Text style={styles.meta}>
          Reputation Score: ★ {(currentUser?.reputation_score ?? 4).toFixed(2)} • Factor:{' '}
          {(currentUser?.reputation_factor ?? 1).toFixed(2)}x
        </Text>

        <TextInput
          style={styles.input}
          placeholder="Username"
          autoCapitalize="none"
          value={username}
          onChangeText={setUsername}
        />
        <TextInput
          style={[styles.input, styles.multiline]}
          multiline
          placeholder="Short bio..."
          value={bio}
          onChangeText={setBio}
        />

        {error && <Text style={styles.error}>{error}</Text>}

        <Pressable style={styles.primaryBtn} onPress={handleSaveProfile}>
          <Text style={styles.primaryBtnText}>Save Profile</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>My Skill Listings ({myListings.length})</Text>
        {myListings.length === 0 ? (
          <Text style={styles.muted}>No listings published yet. Use Explore (+) to add one.</Text>
        ) : (
          myListings.map((item) => (
            <View key={item._id} style={styles.listingRow}>
              <View style={styles.listingInfo}>
                <Text style={styles.listingTitle}>{item.title}</Text>
                <Text style={styles.muted}>
                  {item.exchange_type} • {item.is_active ? 'ACTIVE' : 'INACTIVE'}
                </Text>
              </View>
              <Pressable
                style={styles.toggleBtn}
                onPress={async () => {
                  setError(null);
                  const res = await toggleListingActive(item._id);
                  if (res.ok) showToast(item.is_active ? 'Listing hidden.' : 'Listing is live again.');
                  else setError(res.error ?? 'Could not update listing.');
                }}
              >
                <Text style={styles.toggleText}>{item.is_active ? 'Hide' : 'Activate'}</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Privacy & Data Sovereignty (GDPR / KVKK)</Text>

        <Pressable style={styles.secondaryBtn} onPress={handleExport}>
          <Text style={styles.secondaryBtnText}>Export My Data (JSON Archive)</Text>
        </Pressable>

        {exportedJson && (
          <View style={styles.jsonBox}>
            <Text style={styles.jsonText}>{exportedJson}</Text>
          </View>
        )}

        <Pressable style={styles.outlineDangerBtn} onPress={handleDeleteAccount} disabled={deleting}>
          <Text style={styles.outlineDangerText}>
            {deleting
              ? 'Deleting account...'
              : confirmDelete
                ? 'Tap Again to Permanently Anonymize Account'
                : 'Delete My Account'}
          </Text>
        </Pressable>

        <Pressable style={styles.logoutBtn} onPress={logout}>
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.lg },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  bannerText: { color: '#166534', fontSize: 13, fontWeight: '600', flex: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  meta: { fontSize: 13, color: colors.textMuted },
  muted: { fontSize: 12, color: colors.textMuted },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 12,
    fontSize: 14,
    backgroundColor: colors.background,
    color: colors.text,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  error: { color: colors.danger, fontSize: 12, fontWeight: '600' },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  listingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  listingInfo: { flex: 1, gap: 2 },
  listingTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
  toggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
  },
  toggleText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  secondaryBtn: {
    backgroundColor: colors.primarySoft,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  jsonBox: {
    backgroundColor: '#0F172A',
    borderRadius: radius.sm,
    padding: 12,
    maxHeight: 220,
  },
  jsonText: { color: '#E2E8F0', fontSize: 11, fontFamily: 'monospace' },
  outlineDangerBtn: {
    borderWidth: 1,
    borderColor: colors.danger,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  outlineDangerText: { color: colors.danger, fontWeight: '700', fontSize: 13 },
  logoutBtn: {
    backgroundColor: colors.danger,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  logoutText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});