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
  integrated?: boolean;
  canEditPlayer?: (player: PlayerRecord) => boolean;
  onSaveDraft: (
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
  ) => Promise<void>;
  onDeleteDraft: (playerId: string) => Promise<void>;
  onApply: () => Promise<void>;
}
