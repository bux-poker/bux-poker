import { PublicKey } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getMint,
  getTransferFeeConfig,
  getEpochFee,
  calculateFee,
  getTransferHook,
  createTransferCheckedInstruction,
  createTransferCheckedWithFeeInstruction,
  createTransferCheckedWithTransferHookInstruction,
} from "@solana/spl-token";

const mintContextCache = new Map();
const MINT_CONTEXT_TTL_MS = 60_000;

function cacheKey(mint, tokenProgramId) {
  return `${tokenProgramId.toBase58()}:${mint.toBase58()}`;
}

function isToken2022(tokenProgramId) {
  return tokenProgramId.equals(TOKEN_2022_PROGRAM_ID);
}

function hookProgramId(hook) {
  const programId = hook?.programId;
  if (!programId) return null;
  if (programId.equals(PublicKey.default)) return null;
  return programId;
}

/**
 * Load mint decimals plus Token-2022 fee/hook config used to build transfers.
 */
export async function getMintTransferContext(
  connection,
  mint,
  tokenProgramId
) {
  const key = cacheKey(mint, tokenProgramId);
  const hit = mintContextCache.get(key);
  if (hit && Date.now() - hit.at < MINT_CONTEXT_TTL_MS) return hit.data;

  const mintInfo = await getMint(
    connection,
    mint,
    "confirmed",
    tokenProgramId
  );
  let epochFee = null;
  let hook = null;
  if (isToken2022(tokenProgramId)) {
    const feeConfig = getTransferFeeConfig(mintInfo);
    if (feeConfig) {
      const epochInfo = await connection.getEpochInfo("confirmed");
      epochFee = getEpochFee(feeConfig, BigInt(epochInfo.epoch));
    }
    hook = getTransferHook(mintInfo);
  }

  const data = {
    decimals: mintInfo.decimals,
    epochFee,
    hookProgramId: hookProgramId(hook),
  };
  mintContextCache.set(key, { at: Date.now(), data });
  return data;
}

export function transferFeeOnAmount(epochFee, amount) {
  const n = BigInt(amount);
  if (!epochFee || !epochFee.transferFeeBasisPoints || n <= 0n) return 0n;
  return calculateFee(epochFee, n);
}

/**
 * Smallest debit that still credits `netAmount` after a Token-2022 transfer fee.
 */
export function amountToSendForNet(netAmount, epochFee) {
  const net = BigInt(netAmount);
  if (net <= 0n) return 0n;
  if (!epochFee || !epochFee.transferFeeBasisPoints) return net;

  const bps = BigInt(epochFee.transferFeeBasisPoints);
  if (bps >= 10000n) {
    throw new Error("Token transfer fee is 100% — cannot deliver a net amount");
  }

  let lo = net;
  let hi = (net * 10000n) / (10000n - bps) + 2n;
  const maxFee = BigInt(epochFee.maximumFee ?? 0);
  if (maxFee > 0n) {
    const capped = net + maxFee;
    if (capped < hi) hi = capped;
  }

  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (mid - transferFeeOnAmount(epochFee, mid) >= net) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}

/**
 * Token-2022 mints with fee/hook extensions reject plain Transfer.
 * Always use TransferChecked (or the fee/hook variants).
 */
export async function createCheckedTokenTransferInstruction({
  connection,
  source,
  mint,
  destination,
  owner,
  amount,
  tokenProgramId,
}) {
  const ctx = await getMintTransferContext(connection, mint, tokenProgramId);
  const sendAmount = BigInt(amount);

  if (ctx.hookProgramId) {
    return createTransferCheckedWithTransferHookInstruction(
      connection,
      source,
      mint,
      destination,
      owner,
      sendAmount,
      ctx.decimals,
      [],
      "confirmed",
      tokenProgramId
    );
  }

  if (ctx.epochFee && ctx.epochFee.transferFeeBasisPoints > 0) {
    const fee = transferFeeOnAmount(ctx.epochFee, sendAmount);
    return createTransferCheckedWithFeeInstruction(
      source,
      mint,
      destination,
      owner,
      sendAmount,
      ctx.decimals,
      fee,
      [],
      tokenProgramId
    );
  }

  return createTransferCheckedInstruction(
    source,
    mint,
    destination,
    owner,
    sendAmount,
    ctx.decimals,
    [],
    tokenProgramId
  );
}
