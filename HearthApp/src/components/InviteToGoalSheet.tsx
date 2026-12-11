import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, ActivityIndicator, Alert } from 'react-native';
import Avatar from './Avatar';
import { colors, fontFamily, radius, spacing } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';

type Props = {
  visible: boolean;
  goalId: string;
  goalName: string;
  excludeMemberIds: string[];
  onClose: () => void;
};

export default function InviteToGoalSheet({ visible, goalId, goalName, excludeMemberIds, onClose }: Props) {
  const { members } = useAuth();
  const [invitingId, setInvitingId] = useState<string | null>(null);

  const eligible = members.filter((m) => !excludeMemberIds.includes(m.id));

  async function handleInvite(memberId: string, name: string) {
    setInvitingId(memberId);
    try {
      await api.post(`/goals/${goalId}/invite`, { member_id: memberId });
      Alert.alert('Invited', `${name} will see an invite to join "${goalName}".`);
      onClose();
    } catch (err: any) {
      console.error('Failed to invite to goal', err);
      const message = err?.message?.includes('Already invited')
        ? `${name} has already been invited.`
        : 'Could not send that invite. Try again.';
      Alert.alert('Error', message);
    } finally {
      setInvitingId(null);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <Text style={styles.title}>Invite to "{goalName}"</Text>
        <Text style={styles.subtitle}>Pick a housemate not already saving toward this goal</Text>

        <ScrollView contentContainerStyle={styles.list}>
          {eligible.length === 0 ? (
            <Text style={styles.emptyText}>Everyone's already in on this one.</Text>
          ) : (
            eligible.map((m) => (
              <View key={m.id} style={styles.row}>
                <Avatar initial={m.display_name.charAt(0).toUpperCase()} variant="tint" size={34} />
                <Text style={styles.name}>{m.display_name}</Text>
                {invitingId === m.id ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Pressable style={styles.inviteButton} onPress={() => handleInvite(m.id, m.display_name)}>
                    <Text style={styles.inviteButtonLabel}>Invite</Text>
                  </Pressable>
                )}
              </View>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(32,37,33,0.35)',
  },
  sheet: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 10,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
    maxHeight: '70%',
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: {
    fontFamily: fontFamily.extrabold,
    fontSize: 16,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  subtitle: {
    fontFamily: fontFamily.semibold,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 14,
  },
  list: {
    gap: spacing.sm,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 10,
  },
  name: {
    flex: 1,
    fontFamily: fontFamily.bold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  inviteButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  inviteButtonLabel: {
    fontFamily: fontFamily.bold,
    fontSize: 12,
    color: colors.surface,
  },
});