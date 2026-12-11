import { useState, useCallback } from 'react';
import { ScrollView, StyleSheet, Text, View, Pressable, ActivityIndicator, Alert, Modal } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import Card from '../components/Card';
import IconBadge from '../components/IconBadge';
import AvatarStack from '../components/AvatarStack';
import PrimaryButton from '../components/PrimaryButton';
import { colors, fontFamily, radius, spacing } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';
import { daysUntil, dueLabel, isDueSoon } from '../lib/dueDate';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';

type Rotation = {
  id: string;
  name: string;
  num_days: number;
  current_member_id: string | null;
  next_due_date: string | null;
  is_due: boolean;
  participant_ids: string[];
};

export default function RotationsScreen() {
  const navigation = useNavigation();
  const { household, members } = useAuth();
  const [rotations, setRotations] = useState<Rotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [turnPicker, setTurnPicker] = useState<Rotation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);

  const loadRotations = useCallback(async () => {
    if (!household) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<Rotation[]>(`/households/${household.id}/rotations`);
      setRotations(data);
    } catch (err) {
      console.error('Failed to load rotations', err);
      setError('Could not load rotations. Pull down to try again, or check your connection.');
    } finally {
      setLoading(false);
    }
  }, [household]);

  useFocusEffect(
    useCallback(() => {
      loadRotations();
    }, [loadRotations])
  );

  function displayNameFor(memberId: string | null) {
    return members.find((m) => m.id === memberId)?.display_name ?? 'Unknown';
  }

  function handleCompleteTurn(rotation: Rotation) {
    setTurnPicker(rotation);
  }

  async function submitCompletion(rotationId: string, completedByMemberId: string, currentMemberId: string | null) {
    setTurnPicker(null);
    try {
      const body: { amount: number; completed_by_member_id?: string } = { amount: 0 };
      if (completedByMemberId !== currentMemberId) {
        body.completed_by_member_id = completedByMemberId;
      }
      await api.post(`/rotations/${rotationId}/complete`, body);
      loadRotations();
    } catch (err) {
      console.error('Failed to complete turn', err);
      Alert.alert('Error', 'Could not mark this turn done. Try again.');
    }
  }

function handleDeleteRotation(rotationId: string, rotationName: string) {
  setDeleteTarget({ id: rotationId, name: rotationName });
}

async function confirmDeleteRotation() {
  if (!deleteTarget || !household) return;
  const { id } = deleteTarget;
  setDeleteTarget(null);
  try {
    await api.delete(`/rotations/${id}`);
    loadRotations();
  } catch (err) {
    console.error('Failed to delete rotation', err);
    Alert.alert('Error', 'Could not delete the rotation. Try again.');
  }
}

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Rotations</Text>

        {loading && <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.lg }} />}

        {!loading && error && <Text style={styles.errorText}>{error}</Text>}

        {!loading && !error && rotations.length === 0 && (
          <Text style={styles.emptyText}>No rotations yet — add your first one below.</Text>
        )}

        {!loading &&
          !error &&
          rotations.map((rotation, index) => {
            const daysAway = daysUntil(rotation.next_due_date);
            const urgent = isDueSoon(rotation.is_due, daysAway);
            const countdownText = rotation.next_due_date ? dueLabel(rotation.is_due, daysAway) : null;

            return (
              <Card key={rotation.id} style={styles.rotationCard}>
                <View style={styles.rotationHeader}>
                  <IconBadge tone={index % 2 === 0 ? 'secondary' : 'primary'}>
                    <Feather
                      name="refresh-cw"
                      size={18}
                      color={index % 2 === 0 ? colors.secondary : colors.primary}
                    />
                  </IconBadge>
                  <View style={styles.rotationBody}>
                    <Text style={styles.rotationTitle}>{rotation.name}</Text>
                    <Text style={styles.rotationSubtitle}>
                      {displayNameFor(rotation.current_member_id)}'s turn
                      {countdownText ? (
                        <>
                          {' · '}
                          <Text style={urgent ? styles.dueTextUrgent : styles.dueTextNormal}>{countdownText}</Text>
                        </>
                      ) : null}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => (navigation as any).navigate('EditRotation', { rotation })}
                    hitSlop={8}
                    style={{ marginRight: spacing.sm }}
                  >
                    <Feather name="edit-2" size={18} color={colors.textSecondary} />
                  </Pressable>
                  <Pressable onPress={() => handleDeleteRotation(rotation.id, rotation.name)} hitSlop={8}>
                    <Feather name="trash-2" size={18} color={colors.textSecondary} />
                  </Pressable>
                </View>

                <View style={styles.sharingRow}>
                  <Text style={styles.sharingText}>{rotation.participant_ids.length} people</Text>
                  <AvatarStack
                    people={rotation.participant_ids.map((id) => ({
                      id,
                      initial: displayNameFor(id).charAt(0).toUpperCase(),
                    }))}
                    size={28}
                  />
                </View>

                <Pressable onPress={() => handleCompleteTurn(rotation)}>
                  <Text style={styles.completeLink}>Mark {displayNameFor(rotation.current_member_id)}'s turn done</Text>
                </Pressable>
              </Card>
            );
          })}

        <PrimaryButton label="Add a rotation" onPress={() => navigation.navigate('CreateRotation' as never)} />
      </ScrollView>

      <Modal visible={!!turnPicker} transparent animationType="fade" onRequestClose={() => setTurnPicker(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setTurnPicker(null)} />
        <View style={styles.modalSheet}>
          <Text style={styles.modalTitle}>Who did this?</Text>
          {turnPicker && (
            <Text style={styles.modalSubtitle}>
              It's {displayNameFor(turnPicker.current_member_id)}'s turn for {turnPicker.name}.
            </Text>
          )}
          <View style={styles.modalOptions}>
            {turnPicker?.participant_ids.map((memberId) => (
              <Pressable
                key={memberId}
                style={styles.modalOption}
                onPress={() => submitCompletion(turnPicker.id, memberId, turnPicker.current_member_id)}
              >
                <Text style={styles.modalOptionLabel}>
                  {displayNameFor(memberId)}
                  {memberId === turnPicker.current_member_id ? ' (their turn)' : ''}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.modalCancel} onPress={() => setTurnPicker(null)}>
            <Text style={styles.modalCancelLabel}>Cancel</Text>
          </Pressable>
        </View>
      </Modal>
      <ConfirmDeleteModal
        visible={!!deleteTarget}
        title="Delete rotation"
        message={`Delete "${deleteTarget?.name}"? This can't be undone.`}
        onConfirm={confirmDeleteRotation}
        onCancel={() => setDeleteTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.md,
  },
  title: {
    fontFamily: fontFamily.extrabold,
    fontSize: 22,
    color: colors.textPrimary,
  },
  errorText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.error,
    textAlign: 'center',
    marginVertical: spacing.lg,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginVertical: spacing.lg,
  },
  rotationCard: {
    gap: spacing.md,
  },
  rotationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rotationBody: {
    flex: 1,
  },
  rotationTitle: {
    fontFamily: fontFamily.bold,
    fontSize: 15,
    color: colors.textPrimary,
  },
  rotationSubtitle: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  dueTextNormal: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colors.textSecondary,
  },
  dueTextUrgent: {
    fontFamily: fontFamily.bold,
    fontSize: 12,
    color: colors.error,
  },
  sharingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  sharingText: {
    fontFamily: fontFamily.regular,
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  completeLink: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.primary,
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(32,37,33,0.35)',
  },
  modalSheet: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    top: '30%',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalTitle: {
    fontFamily: fontFamily.extrabold,
    fontSize: 16,
    color: colors.textPrimary,
  },
  modalSubtitle: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  modalOptions: {
    gap: spacing.xs,
  },
  modalOption: {
    paddingVertical: 12,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.button,
    backgroundColor: colors.background,
  },
  modalOptionLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  modalCancel: {
    marginTop: spacing.sm,
    alignItems: 'center',
    paddingVertical: 10,
  },
  modalCancelLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 14,
    color: colors.textSecondary,
  },
});