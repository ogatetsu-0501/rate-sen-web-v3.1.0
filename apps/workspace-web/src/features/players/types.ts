import type {
  PendingLoginCredential,
  PlayerRecord,
} from "@shared/types";

export interface PlayersViewProps {
  players: PlayerRecord[];
  committedPlayers: PlayerRecord[];
  pendingCredentials: PendingLoginCredential[];
  dirtyPlayerIds: string[];
  isBusy: boolean;
  onSaveDraft: (
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
  ) => void;
  onApply: () => Promise<void>;
}
