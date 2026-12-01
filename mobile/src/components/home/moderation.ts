import { ActionSheetIOS, Alert } from 'react-native';

/** The native Report / Block sheet for a reel, a comment or a profile. Blocking asks once before it happens. */
export function reportOrBlock(what: 'reel' | 'comment' | 'user', username: string, block: () => void) {
  ActionSheetIOS.showActionSheetWithOptions(
    { title: username, options: [`Report ${what}`, 'Block user', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
    (i) => {
      if (i === 0) {
        Alert.alert('Thanks for telling us', "This is a test build, so reports aren't sent anywhere yet.");
      } else if (i === 1) {
        Alert.alert(
          `Block ${username}?`,
          "You won't see their reels or comments. In this test build that lasts until the app closes. You can unblock them in Profile.",
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Block', style: 'destructive', onPress: block },
          ],
        );
      }
    },
  );
}
