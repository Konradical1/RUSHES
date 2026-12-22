import { ActionSheetIOS, Alert } from 'react-native';

import { reportEntry } from '@/data/contest';
import { reportGold } from '@/data/gold';

/** Why someone reports a reel, a comment, an account or a contest photo: one list everywhere. */
const REASONS = [
  'Bullying or harassment',
  'Nudity or sexual content',
  'Hate or slurs',
  'Violence or threats',
  'Self-harm',
  'Spam or a fake account',
  'Something else',
];

/** A contest photo's own reason, first in its list. The server takes a face photo down at once on it (the report function, migration 20261215000000_faces.sql): the words must match. */
const IN_IT = "I'm in this photo";

/**
 * The one native Report / Block sheet, for a reel, a comment, a person's page or a contest photo. Report asks why, then
 * calls `report(reason)`, which sends it and (for a reel, a comment or a photo) hides it for you at once. Blocking asks
 * once before it happens; with `block` null there is no Block (a photo being voted on: whose it is stays unknown).
 * `remove`, when given, comes first as Delete (a comment on your own reel).
 */
export function reportOrBlock(
  what: 'reel' | 'comment' | 'user' | 'photo' | 'Crew',
  username: string,
  block: (() => void) | null,
  report: (reason: string) => void,
  remove?: () => void,
) {
  const options = [
    ...(remove ? [`Delete ${what}`] : []), `Report ${what === 'user' ? username : what}`, ...(block ? [`Block ${username}`] : []), 'Cancel',
  ];
  const at = remove ? 1 : 0; // where Report is
  const red = [...(remove ? [0] : []), ...(block ? [at + 1] : [])];
  ActionSheetIOS.showActionSheetWithOptions(
    { title: username || undefined, options, destructiveButtonIndex: red.length ? red : undefined, cancelButtonIndex: options.length - 1 },
    (i) => {
      if (remove && i === 0) remove();
      else if (i === at) {
        const reasons = what === 'photo' ? [IN_IT, ...REASONS] : REASONS;
        ActionSheetIOS.showActionSheetWithOptions(
          { title: `Why are you reporting this ${what === 'user' ? 'account' : what}?`, options: [...reasons, 'Cancel'], cancelButtonIndex: reasons.length },
          (r) => {
            if (r >= reasons.length) return;
            report(reasons[r]);
            Alert.alert(
              'Thanks for telling us',
              `We look at every report within 24 hours. ${what === 'user' ? 'You can block them too, from the same menu.' : what === 'Crew' ? "If you're in it, you can leave it from Crew members." : `You won't see this ${what} again.`}`,
            );
          },
        );
      } else if (block && i === at + 1) {
        Alert.alert(`Block ${username}?`, "You won't see each other's reels or comments, and you won't be friends. You can unblock them in Profile.", [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Block', style: 'destructive', onPress: block },
        ]);
      }
    },
  );
}

/**
 * Report a contest photo: on the board `who` adds Block for its owner; while voting it is left out, since whose photo
 * it is is never shown. `done` runs once a report is sent (close the photo: it is hidden for you at once).
 */
export function reportPhoto(entryId: string, who?: { username: string; block: () => void }, done?: () => void) {
  reportOrBlock('photo', who?.username ?? '', who?.block ?? null, (reason) => {
    reportEntry(entryId, reason);
    reportGold('motion', entryId, reason).catch(() => {}); // its Motion clip too; most have none, and the server says so
    done?.();
  });
}
