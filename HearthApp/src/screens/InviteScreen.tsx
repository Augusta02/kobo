import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, Pressable, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import Avatar from '../components/Avatar';
import BackButton from '../components/BackButton';
import PrimaryButton from '../components/PrimaryButton';
import { colors, fontFamily, radius, spacing } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';

type PendingInvite = {
  code: string;
  expires_at: string;
  invited_name: string | null;
};

function daysAgo(dateStr: string) {
  const then = new Date(dateStr);
  const now = new Date();
  const days = Math.floor((now.getTime() - then.getTime()) / (1000 * 60 * 60 * 24));
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

export default function InviteScreen() {
  const navigation = useNavigation();
  const { household, member, members, allMembers, refreshHousehold } = useAuth();
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteName, setInviteName] = useState('');
  const [generating, setGenerating] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leftMembers = allMembers.filter((m) => m.left_at);

  const loadInvites = useCallback(async () => {
    if (!household) return;
    try {
      const data = await api.get<PendingInvite[]>(`/households/${household.id}/invites`);
      setPendingInvites(data);
    } catch (err) {
      console.error('Failed to load invites', err);
    } finally {
      setLoading(false);
    }
  }, [household]);

  useFocusEffect(
    useCallback(() => {
      loadInvites();
    }, [loadInvites])
  );

  async function handleGenerate() {
    if (!household) return;
    setError(null);
    setGenerating(true);
    try {
      const invite = await api.post<{ code: string; expires_at: string; invited_name: string | null }>(
        `/households/${household.id}/invite`,
        { invited_name: inviteName.trim() || null }
      );
      await Clipboard.setStringAsync(invite.code);
      Alert.alert(
        'Invite copied',
        `Code ${invite.code} copied to your clipboard. Share it with ${inviteName.trim() || 'your housemate'} — it expires in 24 hours.`
      );
      setInviteName('');
      loadInvites();
    } catch (err) {
      console.error('Failed to create invite', err);
      setError('Could not create an invite. Only the household admin can do this.');
    } finally {
      setGenerating(false);
    }
  }

const [copiedCode, setCopiedCode] = useState<string | null>(null);

async function handleCopyCode(code: string) {
  await Clipboard.setStringAsync(code);
  setCopiedCode(code);
  setTimeout(() => setCopiedCode((current) => (current === code ? null : current)), 2000);
}

  function handleMakeAdmin(target: { id: string; display_name: string }) {
    if (!household) return;
    Alert.alert(
      'Make admin',
      `Make ${target.display_name} the household admin? You'll no longer be able to create invites or remove members yourself.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Make admin',
          onPress: async () => {
            setBusyMemberId(target.id);
            try {
              await api.post(`/households/${household.id}/members/${target.id}/transfer-admin`, {});
              await refreshHousehold();
            } catch (err) {
              console.error('Failed to transfer admin', err);
              Alert.alert('Error', 'Could not transfer adminship. Try again.');
            } finally {
              setBusyMemberId(null);
            }
          },
        },
      ]
    );
  }

  async function handleRemove(target: { id: string; display_name: string }) {
    if (!household) return;

    setBusyMemberId(target.id);

    function confirmRemoval() {
      Alert.alert(
        'Remove from household',
        `Remove ${target.display_name}? They'll lose access, but past bills, rotations, and goals they were part of stay in your history.`,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => setBusyMemberId(null) },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: async () => {
              try {
                await api.post(`/households/${household!.id}/members/${target.id}/remove`, {});
                await refreshHousehold();
              } catch (err: any) {
                console.error('Failed to remove member', err);
                const message =
                  err?.message?.includes('Transfer adminship')
                    ? "They're the admin — make someone else admin first, then remove them."
                    : 'Could not remove this member. Try again.';
                Alert.alert('Error', message);
              } finally {
                setBusyMemberId(null);
              }
            },
          },
        ]
      );
    }

    try {
      const debt = await api.get<{
        total: number;
        items: { source: string; name: string; share_amount: number }[];
      }>(`/households/${household.id}/members/${target.id}/outstanding-debt`);

      if (debt.items.length > 0) {
        const breakdown = debt.items
          .map((item) => `• ${item.name} — ₦${Math.round(item.share_amount).toLocaleString()}`)
          .join('\n');
        Alert.alert(
          `${target.display_name} still owes ₦${Math.round(debt.total).toLocaleString()}`,
          `Across these:\n${breakdown}\n\nThis won't be cleared when you remove them — you'll need to settle it outside the app.`,
          [
            { text: 'Cancel', style: 'cancel', onPress: () => setBusyMemberId(null) },
            { text: 'Continue removing', style: 'destructive', onPress: confirmRemoval },
          ]
        );
      } else {
        confirmRemoval();
      }
    } catch (err) {
      console.error('Failed to check outstanding debt', err);
      setBusyMemberId(null);
      Alert.alert('Error', "Could not check their outstanding balance. Try again.");
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>Add your housemates</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View>
          <Text style={styles.label}>Household</Text>
          <Text style={styles.householdName}>{household?.name ?? '—'}</Text>
        </View>

        <View>
          <Text style={styles.label}>Members</Text>
          {loading ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <View style={styles.memberList}>
              {members.map((m) => {
                const isYou = m.id === member?.id;
                const canManage = member?.is_admin && !isYou;
                return (
                  <View key={m.id} style={styles.memberRow}>
                    <Avatar
                      initial={m.display_name.charAt(0).toUpperCase()}
                      variant={isYou ? 'solid' : 'tint'}
                      size={38}
                    />
                    <View style={styles.memberBody}>
                      <Text style={styles.memberName}>
                        {m.display_name} {isYou && <Text style={styles.memberYou}>· you</Text>}
                      </Text>
                      <Text style={styles.memberStatus}>
                        {m.is_admin ? 'Admin' : `Joined ${daysAgo(m.joined_at)}`}
                      </Text>
                      {canManage && (
                        <View style={styles.manageRow}>
                          {busyMemberId === m.id ? (
                            <ActivityIndicator size="small" color={colors.primary} />
                          ) : (
                            <>
                              <Pressable onPress={() => handleMakeAdmin(m)}>
                                <Text style={styles.manageLink}>Make admin</Text>
                              </Pressable>
                              <Pressable onPress={() => handleRemove(m)}>
                                <Text style={styles.manageLinkDestructive}>Remove</Text>
                              </Pressable>
                            </>
                          )}
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
              {pendingInvites.map((invite) => (
                <View key={invite.code} style={styles.memberRow}>
                  <View style={styles.pendingAvatar}>
                    <Text style={styles.pendingInitial}>
                      {(invite.invited_name ?? '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.memberBody}>
                    <Text style={styles.memberName}>{invite.invited_name ?? 'Invited'}</Text>
                    <Text style={styles.memberStatusPending}>Invited · waiting to join</Text>
                  </View>
                  <Pressable onPress={() => handleCopyCode(invite.code)}>
                    <Text style={styles.resendLink}>{copiedCode === invite.code ? 'Copied!' : 'Copy code'}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>

        {leftMembers.length > 0 && (
          <View>
            <Text style={styles.label}>Previously lived here</Text>
            <View style={styles.memberList}>
              {leftMembers.map((m) => (
                <View key={m.id} style={[styles.memberRow, styles.memberRowLeft]}>
                  <Avatar initial={m.display_name.charAt(0).toUpperCase()} variant="tint" size={38} />
                  <View style={styles.memberBody}>
                    <Text style={styles.memberNameMuted}>{m.display_name}</Text>
                    <Text style={styles.memberStatus}>
                      Left {m.left_at ? daysAgo(m.left_at) : ''}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        <View>
          <Text style={styles.label}>Invite someone new</Text>
          <TextInput
            style={styles.input}
            value={inviteName}
            onChangeText={setInviteName}
            placeholder="Their name (optional)"
            placeholderTextColor={colors.textSecondary}
          />
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        <View style={styles.footer}>
          {generating ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <PrimaryButton label="Generate invite code" onPress={handleGenerate} />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  headerTitle: {
    fontFamily: fontFamily.extrabold,
    fontSize: 18,
    color: colors.textPrimary,
  },
  headerSubtitle: {
    paddingHorizontal: spacing.lg,
    marginTop: 6,
    fontFamily: fontFamily.regular,
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.lg,
  },
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 12.5,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  householdName: {
    fontFamily: fontFamily.bold,
    fontSize: 16,
    color: colors.textPrimary,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontFamily: fontFamily.regular,
    fontSize: 15,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  memberList: {
    gap: spacing.sm,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.card,
    padding: 14,
  },
  memberRowLeft: {
    opacity: 0.6,
  },
  memberBody: {
    flex: 1,
  },
  memberName: {
    fontFamily: fontFamily.bold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  memberNameMuted: {
    fontFamily: fontFamily.bold,
    fontSize: 14,
    color: colors.textSecondary,
  },
  memberYou: {
    fontFamily: fontFamily.regular,
    color: colors.textSecondary,
  },
  memberStatus: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  memberStatusPending: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colors.warning,
    marginTop: 1,
  },
  manageRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: 6,
  },
  manageLink: {
    fontFamily: fontFamily.semibold,
    fontSize: 12,
    color: colors.primary,
  },
  manageLinkDestructive: {
    fontFamily: fontFamily.semibold,
    fontSize: 12,
    color: colors.error,
  },
  pendingAvatar: {
    width: 38,
    height: 38,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: '#C7CDBC',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingInitial: {
    fontFamily: fontFamily.bold,
    fontSize: 14,
    color: colors.warning,
  },
  resendLink: {
    fontFamily: fontFamily.semibold,
    fontSize: 12.5,
    color: colors.warning,
  },
  errorText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.error,
    textAlign: 'center',
  },
  footer: {
    marginTop: spacing.md,
  },
});