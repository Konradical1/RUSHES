import { ActionSheetIOS, Alert } from 'react-native';

const REASONS = ['Spam', 'Bullying or harassment', 'Nudity or sexual content', 'Violence or hate', 'Something else'];

/**
 * The native Report / Block sheet for a reel, a comment or a profile. Report asks why, then calls `report(reason)`,
 * which sends it and (for a reel or a comment) hides it for you at once. Blocking asks once before it happens.
 */
export function reportOrBlock(what: 'reel' | 'comment' | 'user', username: string, block: () => void, report: (reason: string) => void) {
  ActionSheetIOS.showActionSheetWithOptions(
    { title: username, options: [`Report ${what}`, 'Block user', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
    (i) => {
      if (i === 0) {
        ActionSheetIOS.showActionSheetWithOptions(
          { title: `Why are you reporting this ${what}?`, options: [...REASONS, 'Cancel'], cancelButtonIndex: REASONS.length },
          (r) => {
            if (r >= REASONS.length) return;
            report(REASONS[r]);
            Alert.alert('Thanks for telling us', what === 'user' ? "We'll look at it." : `We'll look at it. You won't see this ${what} again.`);
          },
        );
      } else if (i === 1) {
        Alert.alert(`Block ${username}?`, "You won't see each other's reels or comments. You can unblock them in Profile.", [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Block', style: 'destructive', onPress: block },
        ]);
      }
    },
  );
}
