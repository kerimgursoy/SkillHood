import React, { useCallback, useMemo, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Share,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../context/AppContext';
import { Avatar } from '../components/Avatar';
import { colors, radius, shadows, spacing, fonts } from '../theme/theme';

export const ProfileScreen: React.FC = () => {
  const {
    currentUser,
    listings,
    logout,
    updateProfile,
    updateNotificationPreferences,
    uploadAvatar,
    removeAvatar,
    toggleListingActive,
    exportUserData,
    deleteAccount,
    transactions,
    refreshWallet,
    refreshMe,
  } = useApp();
  const navigation = useNavigation();

  // Reload ledger + lifetime earnings when Profile opens, so the summary is current.
  useFocusEffect(
    useCallback(() => {
      refreshWallet();
      refreshMe(); // reputation may have changed because someone rated me
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  // Track record: every exchange that was actually paid out has exactly one COMPLETED transaction.
  const trackRecord = useMemo(() => {
    const me = currentUser?._id;
    const done = transactions.filter(
      (t) => t.status === 'COMPLETED' && (t.sender_id === me || t.receiver_id === me)
    );
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const earnedFromLedger = done.filter((t) => t.receiver_id === me).reduce((sum, t) => sum + t.amount, 0);
    return {
      completed: done.length,
      taught: done.filter((t) => t.receiver_id === me).length,
      learned: done.filter((t) => t.sender_id === me).length,
      // The server's lifetime total is exact even beyond the 100 transactions the app loads.
      earned: round2(currentUser?.wallet.lifetime_earned ?? earnedFromLedger),
      spent: round2(done.filter((t) => t.sender_id === me).reduce((sum, t) => sum + t.amount, 0)),
    };
  }, [transactions, currentUser]);

  const [editingProfile, setEditingProfile] = useState(false);
  const [draftUsername, setDraftUsername] = useState<string | null>(null);
  const [draftBio, setDraftBio] = useState<string | null>(null);
  const username = draftUsername ?? currentUser?.username ?? '';
  const bio = draftBio ?? currentUser?.bio ?? '';
  const [exportedJson, setExportedJson] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const toggleEditProfile = () => {
    setError(null);
    if (editingProfile) {
      setDraftUsername(null);
      setDraftBio(null);
      setEditingProfile(false);
    } else {
      setEditingProfile(true);
    }
  };

  const myListings = useMemo(
    () => listings.filter((l) => l.user_id === currentUser?._id),
    [listings, currentUser]
  );

  const showToast = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner((cur) => (cur === msg ? null : cur)), 3500);
  };

  const [saving, setSaving] = useState(false);
  const [updatingPush, setUpdatingPush] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [exporting, setExporting] = useState(false);

  const pushEnabled = currentUser?.notification_preferences?.push_enabled ?? true;

  const handleTogglePush = async (next: boolean) => {
    if (updatingPush) return;
    setError(null);
    setUpdatingPush(true);
    const res = await updateNotificationPreferences(next);
    setUpdatingPush(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not update notification preferences.');
      return;
    }
    showToast(next ? 'Push notifications enabled.' : 'Push notifications muted.');
  };

  const handlePickAvatar = async () => {
    if (uploadingPhoto) return;
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Allow photo library access to upload a profile picture.');
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setUploadingPhoto(true);
    const res = await uploadAvatar(
      asset.uri,
      asset.fileName ?? 'avatar.jpg',
      asset.mimeType ?? 'image/jpeg'
    );
    setUploadingPhoto(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not upload profile picture.');
      return;
    }
    showToast('Profile picture updated.');
  };

  const handleRemoveAvatar = async () => {
    if (uploadingPhoto) return;
    setError(null);
    setUploadingPhoto(true);
    const res = await removeAvatar();
    setUploadingPhoto(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not remove profile picture.');
      return;
    }
    showToast('Profile picture removed.');
  };

  const handleSaveProfile = async () => {
    if (saving) return;
    setError(null);
    setSaving(true);
    const res = await updateProfile(username, bio);
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not update profile.');
      return;
    }
    setDraftUsername(null);
    setDraftBio(null);
    setEditingProfile(false);
    showToast('Profile details updated.');
  };

  const handleExport = async () => {
    if (exporting) return;
    setError(null);
    setExporting(true);
    const res = await exportUserData();
    setExporting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setExportedJson(JSON.stringify(res.data, null, 2));
    showToast('GDPR / KVKK data archive generated.');
  };

  // Data portability means the user can take the file with them, not just read it on screen.
  const handleSaveExport = async () => {
    if (!exportedJson) return;
    if (Platform.OS === 'web') {
      const blob = new Blob([exportedJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skillhood-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      // Built-in share sheet: lets the user send it to Files, mail, etc.
      await Share.share({ message: exportedJson });
    }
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
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {banner && (
        <View style={styles.banner}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.bannerText}>{banner}</Text>
        </View>
      )}

      {error && !editingProfile && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={18} color={colors.danger} />
          <Text style={styles.error}>{error}</Text>
        </View>
      )}

      {/* Design D: who you are, as a note pinned to the board, with inline edit via gear icon. */}
      <View style={styles.profileNote}>
        <View style={styles.noteTape} />
        <Pressable
          style={[styles.gearBtn, editingProfile && styles.gearBtnActive]}
          onPress={toggleEditProfile}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={editingProfile ? 'Close edit profile' : 'Edit profile'}
        >
          <Ionicons
            name={editingProfile ? 'close' : 'settings-outline'}
            size={18}
            color={editingProfile ? colors.onInk : colors.ink}
          />
        </Pressable>

        <View style={styles.noteTop}>
          <Avatar uri={currentUser?.avatar_url} name={currentUser?.username} size={68} />
          <View style={styles.noteInfo}>
            <Text style={styles.noteName}>@{currentUser?.username}</Text>
            {currentUser?.bio ? <Text style={styles.noteBio}>{currentUser.bio}</Text> : null}
            <Text style={styles.noteStats}>
              ★ {(currentUser?.reputation_score ?? 4).toFixed(2)} · TRUST ×
              {(currentUser?.reputation_factor ?? 1).toFixed(2)}
            </Text>
          </View>
        </View>
        <Text style={styles.meta}>Email: {currentUser?.email}</Text>

        {editingProfile && (
          <View style={styles.editSection}>
            <View style={styles.avatarActions}>
              <Pressable style={styles.photoBtn} onPress={handlePickAvatar} disabled={uploadingPhoto}>
                <Ionicons name="camera-outline" size={16} color={colors.text} />
                <Text style={styles.photoBtnText}>
                  {uploadingPhoto ? 'Uploading...' : currentUser?.avatar_url ? 'Change Photo' : 'Upload Photo'}
                </Text>
              </Pressable>
              {currentUser?.avatar_url ? (
                <Pressable onPress={handleRemoveAvatar} disabled={uploadingPhoto}>
                  <Text style={styles.removePhotoText}>Remove photo</Text>
                </Pressable>
              ) : null}
            </View>

            <Text style={styles.fieldLabel}>Username</Text>
            <TextInput
              style={styles.input}
              placeholder="Username"
              autoCapitalize="none"
              value={username}
              onChangeText={setDraftUsername}
            />

            <Text style={styles.fieldLabel}>Bio</Text>
            <TextInput
              style={[styles.input, styles.multiline]}
              multiline
              placeholder="Short bio..."
              value={bio}
              onChangeText={setDraftBio}
            />

            {error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.editActions}>
              <Pressable style={styles.cancelEditBtn} onPress={toggleEditProfile} disabled={saving}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.saveEditBtn} onPress={handleSaveProfile} disabled={saving}>
                <Text style={styles.primaryBtnText}>{saving ? 'Saving...' : 'Save'}</Text>
              </Pressable>
            </View>

            <View style={styles.prefRow}>
              <View style={styles.prefInfo}>
                <Text style={styles.prefTitle}>Push Notifications</Text>
                <Text style={styles.muted}>Get alerts on this device for bookings, deliveries & payouts.</Text>
              </View>
              <Switch
                value={pushEnabled}
                onValueChange={handleTogglePush}
                disabled={updatingPush}
                trackColor={{ false: colors.border, true: colors.primaryBorder }}
                thumbColor={pushEnabled ? colors.primary : colors.surface}
              />
            </View>
          </View>
        )}
      </View>

      <Pressable style={styles.card} onPress={() => navigation.navigate('Exchanges' as never)}>
        <View style={styles.trackHeader}>
          <Text style={styles.cardTitle}>Track Record</Text>
          <Text style={styles.trackLink}>See all in Exchanges ›</Text>
        </View>
        <View style={styles.statRow}>
          <View style={[styles.stat, styles.statDone]}>
            <Text style={styles.statLabel}>Done</Text>
            <Text style={styles.statValue}>{trackRecord.completed}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Earned CR</Text>
            <Text style={styles.statValue}>{trackRecord.earned.toFixed(2)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Spent CR</Text>
            <Text style={styles.statValue}>{trackRecord.spent.toFixed(2)}</Text>
          </View>
        </View>
        <Text style={styles.muted}>
          {trackRecord.taught} as teacher/provider • {trackRecord.learned} as learner/requester • ★{' '}
          {currentUser?.reputation_score.toFixed(2)}
        </Text>
      </Pressable>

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

        <Pressable style={styles.secondaryBtn} onPress={handleExport} disabled={exporting}>
          <Text style={styles.secondaryBtnText}>
            {exporting ? 'Preparing archive...' : 'Export My Data (JSON Archive)'}
          </Text>
        </Pressable>

        {exportedJson && (
          <>
            <Pressable style={styles.secondaryBtn} onPress={handleSaveExport}>
              <Text style={styles.secondaryBtnText}>
                {Platform.OS === 'web' ? 'Download .json File' : 'Share / Save Archive'}
              </Text>
            </Pressable>
            {/* ScrollView, not View: a View with maxHeight neither scrolls nor clips, so long
                text spilled over the buttons below. nestedScrollEnabled lets it scroll on
                Android even though the whole screen is also a ScrollView. */}
            <ScrollView style={styles.jsonBox} nestedScrollEnabled>
              <Text style={styles.jsonText} selectable>
                {exportedJson}
              </Text>
            </ScrollView>
            <Pressable onPress={() => setExportedJson(null)}>
              <Text style={styles.closeArchiveText}>Close archive</Text>
            </Pressable>
          </>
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
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.md,
    gap: spacing.lg,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  bannerText: { fontFamily: fonts.bodySemi, color: colors.success, fontSize: 13, flex: 1 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.danger,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 10,
    ...shadows.card,
  },
  cardTitle: {
    fontFamily: fonts.display,
    fontSize: 26,
    color: colors.text,
    lineHeight: 28,
    textTransform: 'uppercase',
  },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4 },
  avatarActions: {
    flex: 1,
    gap: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  prefInfo: { flex: 1, gap: 2 },
  prefTitle: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.text },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    alignSelf: 'flex-start',
    borderWidth: 2,
    borderColor: colors.border,
  },
  photoBtnText: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.text,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  removePhotoText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.textMuted },
  meta: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
  muted: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
  trackHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  trackLink: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.text,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    textDecorationLine: 'underline',
  },
  statRow: { flexDirection: 'row', gap: spacing.sm },
  stat: {
    flex: 1,
    alignItems: 'flex-start',
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderRadius: 0,
    borderWidth: 2,
    borderColor: colors.border,
    paddingHorizontal: 10,
  },
  statValue: {
    fontFamily: fonts.display,
    fontSize: 28,
    color: colors.ink,
  },
  input: { fontFamily: fonts.body,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 12,
    fontSize: 14,
    backgroundColor: colors.background,
    color: colors.text,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  error: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 12 },
  primaryBtn: {
    backgroundColor: colors.ink,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  primaryBtnText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  listingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    borderWidth: 2,
    borderColor: colors.border,
  },
  listingInfo: { flex: 1, gap: 2 },
  listingTitle: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text },
  toggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
  },
  toggleText: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.text,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  secondaryBtn: {
    backgroundColor: colors.surface,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  secondaryBtnText: {
    fontFamily: fonts.monoBold,
    color: colors.text,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  jsonBox: {
    backgroundColor: colors.ink,
    borderRadius: radius.sm,
    padding: 12,
    maxHeight: 220,
    overflow: 'hidden',
  },
  jsonText: { color: colors.onInk, fontSize: 11, fontFamily: fonts.mono },
  closeArchiveText: { fontFamily: fonts.bodySemi,
    color: colors.textMuted,
    textAlign: 'center',
    fontSize: 12,
  },
  outlineDangerBtn: {
    borderWidth: 2,
    borderColor: colors.danger,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderStyle: 'dashed',
  },
  outlineDangerText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.danger,
    fontSize: 13,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  logoutBtn: {
    backgroundColor: colors.ink,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  logoutText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  statDone: {
    backgroundColor: colors.live,
  },
  statLabel: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.ink,
    textTransform: 'uppercase',
  },
  profileNote: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
    marginTop: 8,
    position: 'relative',
    ...shadows.elevated,
  },
  gearBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  gearBtnActive: {
    backgroundColor: colors.ink,
  },
  noteTape: {
    position: 'absolute',
    top: -10,
    left: '40%',
    width: 60,
    height: 18,
    backgroundColor: colors.pink,
    opacity: 0.85,
    transform: [{ rotate: '-3deg' }],
  },
  noteTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingRight: 42,
  },
  noteInfo: {
    flex: 1,
    gap: 3,
  },
  editSection: {
    borderTopWidth: 2,
    borderTopColor: colors.border,
    paddingTop: 12,
    gap: 8,
  },
  fieldLabel: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  editActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  cancelEditBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    paddingVertical: 11,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  saveEditBtn: {
    flex: 2,
    backgroundColor: colors.ink,
    paddingVertical: 11,
    borderRadius: radius.sm,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  noteName: {
    fontFamily: fonts.bodyHeavy,
    fontSize: 22,
    color: colors.text,
  },
  noteBio: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.text,
  },
  noteStats: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.text,
  },
});