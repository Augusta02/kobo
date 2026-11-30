import { StyleSheet, Text, View } from 'react-native';
import { colors, fontFamily, radius } from '../theme';

type BalancePillProps = {
  amount: string;
  direction?: 'in' | 'out' | 'neutral';
  size?: 'sm' | 'md' | 'lg';
};

const toneMap = {
  in: { bg: colors.successTint, fg: colors.success },
  out: { bg: colors.errorTint, fg: colors.error },
  neutral: { bg: colors.primaryTint, fg: colors.primary },
};

export default function BalancePill({ amount, direction = 'neutral', size = 'md' }: BalancePillProps) {
  const { bg, fg } = toneMap[direction];
  const isLg = size === 'lg';
  const isSm = size === 'sm';
  return (
    <View style={[styles.pill, { backgroundColor: bg }, isLg && styles.pillLg, isSm && styles.pillSm]}>
      <Text style={[styles.label, { color: fg }, isLg && styles.labelLg, isSm && styles.labelSm]}>
        {amount}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    alignSelf: 'flex-start',
  },
  pillLg: {
    paddingVertical: 8,
    paddingHorizontal: 18,
  },
  pillSm: {
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  label: {
    fontFamily: fontFamily.bold,
    fontSize: 13,
  },
  labelLg: {
    fontSize: 18,
  },
  labelSm: {
    fontSize: 11.5,
  },
});