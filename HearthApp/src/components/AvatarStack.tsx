import { StyleSheet, Text, View } from 'react-native';
import Avatar from './Avatar';
import { colors, fontFamily } from '../theme';

type Person = { id: string; initial: string };

type AvatarStackProps = {
  people: Person[];
  size?: number;
  max?: number;
};

export default function AvatarStack({ people, size = 28, max = 4 }: AvatarStackProps) {
  const shown = people.slice(0, max);
  const overflow = people.length - shown.length;
  const overlap = size * 0.4;
  const ringSize = size + 4;

  return (
    <View style={styles.row}>
      {shown.map((person, index) => (
        <View
          key={person.id}
          style={[
            styles.ring,
            {
              width: ringSize,
              height: ringSize,
              borderRadius: ringSize / 2,
              marginLeft: index === 0 ? 0 : -overlap,
              zIndex: shown.length - index,
            },
          ]}
        >
          <Avatar initial={person.initial} variant="tint" size={size} />
        </View>
      ))}
      {overflow > 0 && (
        <View
          style={[
            styles.ring,
            styles.overflowBadge,
            { width: ringSize, height: ringSize, borderRadius: ringSize / 2, marginLeft: -overlap },
          ]}
        >
          <Text style={styles.overflowLabel}>+{overflow}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ring: {
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowBadge: {
    backgroundColor: colors.border,
  },
  overflowLabel: {
    fontFamily: fontFamily.bold,
    fontSize: 10,
    color: colors.textSecondary,
  },
});