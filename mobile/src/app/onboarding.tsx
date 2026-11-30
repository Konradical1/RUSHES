import { View } from 'react-native';

import { BigWords, Button, Screen } from '@/components/ui';
import { useStore } from '@/data/store';

// Placeholder: the onboarding builder replaces this file.
export default function Onboarding() {
  const { setMe } = useStore();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <BigWords words={['onboarding.']} variant="displayMedium" />
      </View>
      <Button title="Finish onboarding" onPress={() => setMe({ onboarded: true })} />
    </Screen>
  );
}
