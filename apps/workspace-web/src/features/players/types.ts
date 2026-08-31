import type {
  PendingLoginCredential,
  PlayerRecord,
  RatingStateDocument,
} from "@shared/types";

export interface PlayersViewProps {
  players: PlayerRecord[];
  committedPlayers: PlayerRecord[];
  pendingCredentials: PendingLoginCredential[];
  dirtyPlayerIds: string[];
  protectedPlayerIds: Set<string>;
  publishedRatingState: RatingStateDocument | null;
  isBusy: boolean;
  onSaveDraft: (
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
  ) => void;
  onDeleteDraft: (playerId: string) => void;
  onApply: () => Promise<void>;
}
