import type { Card } from "@shared/types/poker";
import type {
  TableReactionEmojiId,
  TableReactionEvent,
  TableReactionKind,
} from "./tableReactions";

export interface PokerTableProps {
  gameId: string;
  turnTimer?: { userId: string; expiresAt: number; duration: number } | null;
  players: Array<{
    id: string;
    name: string;
    chips: number;
    seatNumber: number;
    holeCards?: Card[];
    isActive?: boolean;
    isDealer?: boolean;
    isSmallBlind?: boolean;
    isBigBlind?: boolean;
    avatarUrl?: string;
    userId?: string;
    contribution?: number;
    status?: string;
    lastAction?: string;
    lastActionSeq?: number;
    showdownRevealStatus?: string | null;
    isAway?: boolean;
  }>;
  communityCards: Card[];
  pot: number;
  sidePots?: Array<{
    amount: number;
    label?: string;
    eligiblePlayerIds: string[];
  }>;
  tournamentCountdown?: { startTime: string; seconds: number } | null;
  currentBet: number;
  currentPlayer?: string;
  smallBlind?: number;
  bigBlind?: number;
  myUserId?: string;
  forceSeatCardsFaceDown?: boolean;
  /** Table-test only: show every seat's hole cards face up for layout tuning. */
  debugAllSeatCardsFaceUp?: boolean;
  /** Use desktop seat spacing/sizing (game pages force this on mobile/PWA). */
  forceDesktopLayout?: boolean;
  topLeftBlinds?: string;
  topLeftTimer?: string;
  topRightPosition?: string;
  topRightPlayers?: string;
  showdownActive?: boolean;
  showdownResults?: unknown;
  onTournamentLobbyClick?: () => void;
  /** Live emoji reactions to render over seats */
  reactions?: TableReactionEvent[];
  /** Send a self-react or throw at another player */
  onSendReaction?: (opts: {
    emojiId: TableReactionEmojiId;
    toUserId: string;
    kind: TableReactionKind;
    fromUserId?: string;
  }) => void;
  /** Remaining ms before this user can send another emoji */
  reactionCooldownMs?: number;
}
