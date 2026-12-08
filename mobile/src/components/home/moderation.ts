import { ActionSheetIOS, Alert } from 'react-native';

/** Why someone reports a reel, a comment or an account: one list everywhere. */
const REASONS = [
  'Bullying or harassment',
  'Nudity or sexual content',
  'Hate or slurs',
  'Violence or threats',
  'Self-harm',
  'Spam or a fake account',
  'Something else',
];

/**
 * The one native Report / Block sheet, for a reel, a comment or a person's page. Report asks why, then calls
 * `report(reason)`, which sends it and (for a reel or a comment) hides it for you at once. Blocking asks once before
 * it happens. `remove`, when given, comes first as Delete (a comment on your own reel).
 */
export function reportOrBlock(
  what: 'reel' | 'comment' | 'user',
  username: string,
  block: () => void,
  report: (reason: string) => void,
  remove?: () => void,
) {
  const options = [...(remove ? [`Delete ${what}`] : []), `Report ${what === 'user' ? username : what}`, `Block ${username}`, 'Cancel'];
  const at = remove ? 1 : 0; // where Report is
  ActionSheetIOS.showActionSheetWithOptions(
    { title: username, options, destructiveButtonIndex: remove ? [0, at + 1] : at + 1, cancelButtonIndex: at + 2 },
    (i) => {
      if (remove && i === 0) remove();
      else if (i === at) {
        ActionSheetIOS.showActionSheetWithOptions(
          { title: `Why are you reporting this ${what === 'user' ? 'account' : what}?`, options: [...REASONS, 'Cancel'], cancelButtonIndex: REASONS.length },
          (r) => {
            if (r >= REASONS.length) return;
            report(REASONS[r]);
            Alert.alert(
              'Thanks for telling us',
              `We look at every report within 24 hours. ${what === 'user' ? 'You can block them too, from the same menu.' : `You won't see this ${what} again.`}`,
            );
          },
        );
      } else if (i === at + 1) {
        Alert.alert(`Block ${username}?`, "You won't see each other's reels or comments, and you won't be friends. You can unblock them in Profile.", [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Block', style: 'destructive', onPress: block },
        ]);
      }
    },
  );
}
