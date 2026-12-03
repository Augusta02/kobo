import { useCallback, useEffect, useState } from 'react';
import { subscribeToDataChanged } from '../lib/events';
import { ScrollView, StyleSheet, Text, View, Pressable, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import Card from '../components/Card';
import IconBadge from '../components/IconBadge';
import StatusChip from '../components/StatusChip';
import { colors, fontFamily, spacing, radius } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';
import PrimaryButton from '../components/PrimaryButton';

type GoalParticipant = {
  member_id: string;
  share_amount: number;
  contributed_so_far: number;
  remaining: number;
  is_complete: boolean;
};

type GoalContribution = { 
  id: string;
  member_id: string; 
  amount: number; 
  contributed_at: string;
 };

type Goal = {
  id: string;
  name: string;
  target_amount: number;
  total_saved: number;
  is_complete: boolean;
  contributions: GoalContribution[]
  participants: GoalParticipant[];
};



// Complementary to the theme's green (primary/success/secondary), chosen so
// each contributor's segment reads as distinct at a glance rather than
// borrowing warning/error tones that already mean something else in the app.
const CONTRIBUTOR_COLORS = ['#2B5940', '#C97B4A', '#B9935A', '#8A4A33'];

function formatMoney(amount: number) {
  return `₦${Math.round(amount).toLocaleString()}`;
}

function colorFor(index: number) {
  return CONTRIBUTOR_COLORS[index % CONTRIBUTOR_COLORS.length];
}

// Segment widths are each participant's contribution as a share of the
// overall target — not their own assigned share — so the bar always reads
// as "how much of the whole goal is done," clamped so it can never visually
// overflow past 100% even if someone contributes beyond their assigned share.
function buildSegments(goal: Goal) {
  let used = 0;
  return goal.participants.map((participant, index) => {
    const raw = Number(goal.target_amount) > 0
      ? (Number(participant.contributed_so_far) / Number(goal.target_amount)) * 100
      : 0;
    const remaining = Math.max(100 - used, 0);
    const pct = Math.min(raw, remaining);
    used += pct;
    return { memberId: participant.member_id, pct, color: colorFor(index) };
  });
}

export default function GoalsScreen() {
  const navigation = useNavigation();
  const { household, members } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);

  const loadGoals = useCallback(async () => {
    if (!household) return;
    try {
      const data = await api.get<Goal[]>(`/households/${household.id}/goals`);
      setGoals(data);
    } catch (err) {
      console.error('Failed to load goals', err);
    } finally {
      setLoading(false);
    }
  }, [household]);

  useFocusEffect(
    useCallback(() => {
      loadGoals();
      const interval = setInterval(loadGoals, 5 * 60 * 1000);
      return () => clearInterval(interval);
    }, [loadGoals])
  );

  useEffect(() => {
    const unsubscribe = subscribeToDataChanged(loadGoals);
    return unsubscribe;
  }, [loadGoals]);
  const nameFor = (memberId: string) =>
    members.find((m) => m.id === memberId)?.display_name ?? 'Someone';

  function handleDeleteGoal(goalId: string, goalName: string) {
    Alert.alert(
      'Delete goal',
      `Delete "${goalName}"? This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/goals/${goalId}`);
              loadGoals();
            } catch (err) {
              console.error('Failed to delete goal', err);
              Alert.alert('Error', 'Could not delete the goal. Try again.');
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Goals</Text>

        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : goals.length === 0 ? (
          <Text style={styles.emptyText}>No goals yet — start one below.</Text>
        ) : (
          goals.map((goal, index) => {
            const pct = Number(goal.target_amount) > 0
              ? Math.round((Number(goal.total_saved) / Number(goal.target_amount)) * 100)
              : 0;
            const segments = buildSegments(goal);

            return (
              <Card key={goal.id} style={styles.goalCard}>
                <View style={styles.goalHeaderRow}>
                  <IconBadge tone={index % 2 === 0 ? 'success' : 'secondary'}>
                    <Feather
                      name="target"
                      size={18}
                      color={index % 2 === 0 ? colors.success : colors.secondary}
                    />
                  </IconBadge>
                  <View style={styles.goalBody}>
                    <Text style={styles.goalName}>{goal.name}</Text>
                    <Text style={styles.goalTarget}>
                      {formatMoney(goal.total_saved)} of {formatMoney(goal.target_amount)} · {pct}%
                    </Text>
                  </View>
                  {goal.is_complete && <StatusChip label="Complete" tone="success" />}
                  <Pressable
                    onPress={() => (navigation as any).navigate('EditGoal', { goal })}
                    hitSlop={8}
                    style={styles.iconSpacing}
                  >
                    <Feather name="edit-2" size={16} color={colors.textSecondary} />
                  </Pressable>
                  <Pressable onPress={() => handleDeleteGoal(goal.id, goal.name)} hitSlop={8}>
                    <Feather name="trash-2" size={16} color={colors.textSecondary} />
                  </Pressable>
                </View>

                <View style={styles.progressTrack}>
                  {segments.map((seg) => (
                    <View
                      key={seg.memberId}
                      style={{ height: '100%', width: `${seg.pct}%`, backgroundColor: seg.color }}
                    />
                  ))}
                </View>

                <View style={styles.breakdown}>
                  {goal.participants.map((participant, pIndex) => (
                    <View key={participant.member_id} style={styles.breakdownRow}>
                      <View style={styles.breakdownLeft}>
                        <View style={[styles.dot, { backgroundColor: colorFor(pIndex) }]} />
                        <Text style={styles.personName}>{nameFor(participant.member_id)}</Text>
                      </View>
                      <Text style={styles.personShare}>{formatMoney(participant.contributed_so_far)}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.divider} />
                <View style={styles.cardActions}>
                  <Pressable
                    onPress={() => (navigation as any).navigate('GoalContributions', { goalId: goal.id, goalName: goal.name })}
                  >
                    <Text style={styles.historyLink}>History</Text>
                  </Pressable>
                  <Pressable onPress={() => (navigation as any).navigate('AddContribution', { goalId: goal.id })}>
                    <Text style={styles.addLink}>+ Add contribution</Text>
                  </Pressable>
                </View>
              </Card>
            );
          })
        )}

        <PrimaryButton label="+ Start a new goal" onPress={() => navigation.navigate('CreateGoal' as never)} />
      </ScrollView>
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
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  goalCard: {
    gap: spacing.sm,
  },
  goalName: {
    fontFamily: fontFamily.bold,
    fontSize: 15,
    color: colors.textPrimary,
  },
  goalTarget: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  progressTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  breakdown: {
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: radius.full,
  },
  personName: {
    fontFamily: fontFamily.regular,
    fontSize: 14,
    color: colors.textPrimary,
  },
  personShare: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginTop: spacing.xs,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyLink: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.textSecondary,
  },
  addLink: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.primary,
  },
  goalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  goalBody: {
    flex: 1,
  },
  iconSpacing: {
    marginRight: spacing.sm,
    marginLeft: spacing.sm,
  },
  newGoalLinkWrap: {
    alignItems: 'center',
    paddingVertical: 10,
  },
});