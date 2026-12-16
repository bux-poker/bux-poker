import { prisma } from "../../config/database.js";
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
 * When posting to Discord, host must be one of the selected guilds (serverIds).
 * Defaults to the first selected server when hostServerId is omitted.
 */
export async function resolveHostServerId(hostServerId, serverIds = []) {
  const guildIds = Array.isArray(serverIds)
    ? serverIds.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const raw = hostServerId != null ? String(hostServerId).trim() : "";
  const candidate = raw || guildIds[0] || "";
  if (!candidate) return null;

  const server = await prisma.discordServer.findFirst({
    where: {
      OR: [{ id: candidate }, { serverId: candidate }],
      enabled: true,
    },
    select: { id: true, serverId: true, serverName: true },
  });
  if (!server) {
    const err = new Error("Invalid host Discord server");
    err.status = 400;
    throw err;
  }
  if (
    guildIds.length > 0 &&
    !guildIds.includes(server.serverId) &&
    !guildIds.includes(server.id)
  ) {
    const err = new Error(
      "Host server must be one of the selected Discord servers"
    );
    err.status = 400;
    throw err;
  }
  return server.id;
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
