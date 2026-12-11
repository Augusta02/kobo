import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, Pressable, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import Card from '../components/Card';
import BackButton from '../components/BackButton';
import { colors, fontFamily, spacing } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';
import { subscribeToDataChanged, emitDataChanged } from '../lib/events';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';

type GoalContribution = { id: string; member_id: string; amount: number; contributed_at: string };
type Goal = { id: string; contributions: GoalContribution[] };

function formatMoney(amount: number) {
  return `₦${Math.round(amount).toLocaleString()}`;
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function GoalContributionsScreen() {
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { goalId, goalName } = route.params;
  const { household,member, members } = useAuth();
  const [contributions, setContributions] = useState<GoalContribution[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<GoalContribution | null>(null);

  const load = useCallback(async () => {
    if (!household) return;
    try {
      const goals = await api.get<Goal[]>(`/households/${household.id}/goals`);
      const match = goals.find((g) => g.id === goalId);
      setContributions(match ? [...match.contributions].reverse() : []);
    } catch (err) {
      console.error('Failed to load contributions', err);
    } finally {
      setLoading(false);
    }
  }, [household, goalId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => {
    const unsubscribe = subscribeToDataChanged(load);
    return unsubscribe;
  }, [load]);

  const nameFor = (memberId: string) =>
    members.find((m) => m.id === memberId)?.display_name ?? 'Someone';

function handleDelete(contribution: GoalContribution) {
  setDeleteTarget(contribution);
}

async function confirmDeleteContribution() {
  if (!deleteTarget) return;
  const { id } = deleteTarget;
  setDeleteTarget(null);
  try {
    await api.delete(`/goals/${goalId}/contributions/${id}`);
    emitDataChanged();
    load();
  } catch (err) {
    console.error('Failed to delete contribution', err);
    Alert.alert('Error', 'Could not delete the contribution. Try again.');
  }
}

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>{goalName}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : contributions.length === 0 ? (
          <Text style={styles.emptyText}>No contributions logged yet.</Text>
        ) : (
          contributions.map((contribution) => (
            <Card key={contribution.id} style={styles.row}>
              <View style={styles.body}>
                <Text style={styles.name}>{nameFor(contribution.member_id)}</Text>
                <Text style={styles.date}>{formatDate(contribution.contributed_at)}</Text>
              </View>
              <Text style={styles.amount}>{formatMoney(contribution.amount)}</Text>
              {(contribution.member_id === member?.id || member?.is_admin) && (
                <>
                  <Pressable
                    onPress={() => (navigation as any).navigate('EditContribution', { goalId, contribution })}
                    hitSlop={8}
                    style={styles.iconSpacing}
                  >
                    <Feather name="edit-2" size={16} color={colors.textSecondary} />
                  </Pressable>
                  <Pressable onPress={() => handleDelete(contribution)} hitSlop={8}>
                    <Feather name="trash-2" size={16} color={colors.textSecondary} />
                  </Pressable>
                </>
              )}
            </Card>
          ))
        )}
      </ScrollView>
      <ConfirmDeleteModal
        visible={!!deleteTarget}
        title="Delete contribution"
        message={
          deleteTarget
            ? `Delete ${nameFor(deleteTarget.member_id)}'s ${formatMoney(deleteTarget.amount)} contribution? This can't be undone.`
            : ''
        }
        onConfirm={confirmDeleteContribution}
        onCancel={() => setDeleteTarget(null)}
      />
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
    paddingBottom: spacing.xs,
  },
  headerTitle: { fontFamily: fontFamily.extrabold, fontSize: 19, color: colors.textPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  body: { flex: 1 },
  name: { fontFamily: fontFamily.bold, fontSize: 14, color: colors.textPrimary },
  date: { fontFamily: fontFamily.regular, fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  amount: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.textPrimary },
  iconSpacing: { marginLeft: spacing.sm },
});