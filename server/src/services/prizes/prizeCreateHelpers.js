import { prisma } from "../../config/database.js";
import { getUserManagedDiscordServers } from "../../utils/tournamentAdminAccess.js";
import { preferredHostGuildIdForCreator } from "../../utils/tournamentHostByCreator.js";
import {
  lamportsToSolString,
  validateAndNormalizePrizeConfig,
} from "./prizeStructure.js";
import {
  getSharedPrizeWalletAddress,
  isPrizeWalletConfigured,
  isSharedPrizeWalletConfigured,
} from "./prizeWallet.js";
import { buildPrizeDepositRequirements } from "./prizeDeposit.js";

export async function resolvePrizeClaimServerId(prizeClaimServerId) {
  if (!prizeClaimServerId) return null;
  const byInternal = await prisma.discordServer.findUnique({
    where: { id: String(prizeClaimServerId) },
    select: { id: true },
  });
  if (byInternal) return byInternal.id;
  const byGuild = await prisma.discordServer.findUnique({
    where: { serverId: String(prizeClaimServerId) },
    select: { id: true },
  });
  return byGuild?.id ?? null;
}

/**
 * Resolve host Discord server (internal DiscordServer.id).
 * Prefer fixed creator→guild mapping for multi-server admins; otherwise the
 * creator's managed server among selected post targets (or explicit pick).
 */
export async function resolveHostServerId(
  hostServerId,
  serverIds = [],
  { userId, discordId } = {}
) {
  const preferredGuild = preferredHostGuildIdForCreator(discordId);
  if (preferredGuild) {
    const mapped = await prisma.discordServer.findFirst({
      where: { serverId: preferredGuild, enabled: true },
      select: { id: true },
    });
    if (mapped) return mapped.id;
  }

  const guildIds = Array.isArray(serverIds)
    ? serverIds.map((s) => String(s).trim()).filter(Boolean)
    : [];
  if (guildIds.length === 0) return null;

  let managedGuildIds = null;
  if (userId || discordId) {
    const managed = await getUserManagedDiscordServers({ userId, discordId });
    if (!managed.rateLimited) {
      // Allowlisted / bootstrap creators can host as any selected server.
      if (managed.allowlist || managed.bootstrap) {
        managedGuildIds = null;
      } else {
        managedGuildIds = new Set(
          (managed.servers || []).map((s) => String(s.serverId))
        );
      }
    }
  }

  const selectedServers = await prisma.discordServer.findMany({
    where: {
      enabled: true,
      OR: [{ serverId: { in: guildIds } }, { id: { in: guildIds } }],
    },
    select: { id: true, serverId: true, serverName: true },
  });

  const hostCandidates = selectedServers.filter((s) => {
    if (!managedGuildIds) return true;
    return managedGuildIds.has(String(s.serverId));
  });

  if (hostCandidates.length === 0) {
    const err = new Error(
      "Host server must be a Discord server you admin (and selected for posting)"
    );
    err.status = 400;
    throw err;
  }

  const raw = hostServerId != null ? String(hostServerId).trim() : "";
  if (raw) {
    const picked = hostCandidates.find(
      (s) => s.id === raw || s.serverId === raw
    );
    if (!picked) {
      const err = new Error(
        "Host server must be one of your admin Discord servers among the selected servers"
      );
      err.status = 400;
      throw err;
    }
    return picked.id;
  }

  // Exactly one server you admin among the selection → that is the host.
  if (hostCandidates.length === 1) return hostCandidates[0].id;

  // Multiple possible hosts and no explicit pick — require the form radio.
  const err = new Error(
    "Select which of your Discord servers is the host (the community creating this tournament)"
  );
  err.status = 400;
  throw err;
}

/**
 * Build prisma create/update fields for tournament or league prize config.
 */
export async function buildPrizeFieldsFromRequest(body, { maxPlayers, requirePrizes }) {
  const {
    prizePlaces,
    prizeMode,
    prizeStructure,
    refundWalletAddress,
    prizeClaimServerId,
  } = body;

  if (!requirePrizes) {
    return {
      prizePlaces: 0,
      prizeMode: null,
      prizeStructureJson: "[]",
      prizeWalletAddress: null,
      prizeWalletSecretEnc: null,
      prizeFundingStatus: null,
      prizeFeeSolLamports: null,
      refundWalletAddress: null,
      prizeClaimServerId: null,
      hasPrizes: false,
    };
  }

  const claimServerInternalId = await resolvePrizeClaimServerId(prizeClaimServerId);

  const normalized = validateAndNormalizePrizeConfig({
    prizePlaces,
    prizeMode,
    prizeStructure,
    maxPlayers,
    refundWalletAddress,
    prizeClaimServerId: claimServerInternalId,
  });

  if (normalized.prizeMode === "MANUAL" && !claimServerInternalId) {
    const err = new Error("Invalid prize claim Discord server");
    err.status = 400;
    throw err;
  }

  const base = {
    prizePlaces: normalized.prizePlaces,
    prizeMode: normalized.prizeMode,
    prizeStructureJson: normalized.prizeStructureJson,
    prizeFundingStatus: normalized.prizeFundingStatus,
    prizeFeeSolLamports: normalized.prizeFeeSolLamports,
    refundWalletAddress: normalized.refundWalletAddress,
    prizeClaimServerId: claimServerInternalId,
    hasPrizes: true,
    prizeWalletAddress: null,
    prizeWalletSecretEnc: null,
  };

  if (normalized.prizeMode === "WALLET") {
    if (!isSharedPrizeWalletConfigured()) {
      const err = new Error(
        "Shared prize wallet is not configured on the server. Set PRIZE_WALLET_PRIVATE_KEY (Fly secret) before creating auto-claim tournaments."
      );
      err.status = 503;
      throw err;
    }
    const sharedAddress = getSharedPrizeWalletAddress();
    const depositRequirements = buildPrizeDepositRequirements({
      prizeStructureJson: normalized.prizeStructureJson,
      feeLamports: normalized.prizeFeeSolLamports,
      prizeWalletAddress: sharedAddress,
    });

    return {
      ...base,
      prizeWalletAddress: sharedAddress,
      // Signing uses Fly env key; do not store per-event secrets.
      prizeWalletSecretEnc: null,
      prizeFundingStatus: "PENDING",
      prizeFundingSummary: {
        prizeWalletAddress: sharedAddress,
        requiredFeeSol: lamportsToSolString(normalized.prizeFeeSolLamports),
        fundingStatus: "PENDING",
        walletConfigured: true,
      },
      depositRequirements,
    };
  }

  return base;
}

export function attachPrizeFundingSummary(record) {
  if (!record) return record;
  const walletConfigured = isPrizeWalletConfigured(record);
  const { prizeWalletSecretEnc: _secret, ...safe } = record;
  if (safe.prizeMode !== "WALLET") return safe;

  let depositRequirements = null;
  try {
    if (safe.prizeStructureJson && safe.prizeWalletAddress) {
      depositRequirements = buildPrizeDepositRequirements({
        prizeStructureJson: safe.prizeStructureJson,
        feeLamports: safe.prizeFeeSolLamports,
        prizeWalletAddress: safe.prizeWalletAddress,
      });
    }
  } catch {
    depositRequirements = null;
  }

  return {
    ...safe,
    prizeFeeSolLamports:
      safe.prizeFeeSolLamports != null
        ? safe.prizeFeeSolLamports.toString()
        : null,
    depositRequirements,
    prizeFundingSummary: safe.prizeFundingSummary ?? {
      prizeWalletAddress: safe.prizeWalletAddress,
      requiredFeeSol: safe.prizeFeeSolLamports
        ? lamportsToSolString(safe.prizeFeeSolLamports)
        : null,
      fundingStatus: safe.prizeFundingStatus,
      walletConfigured,
    },
  };
}
