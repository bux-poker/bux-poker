/**
 * When an admin holds roles in multiple Discord servers, map their Discord
 * user id → the guild that should be shown as Host on tournament posts.
 * Values are Discord guild snowflakes (DiscordServer.serverId).
 */
export const HOST_GUILD_BY_CREATOR_DISCORD_ID = {
  // Tom [SLOTTO] → BUX$DAO
  "931160720261939230": "948253353907986442",
  // CannaSolz admin → CannaSolz/CannaSolz420
  "890398220600115271": "1013340908281937981",
};

/**
 * @param {string | null | undefined} discordId
 * @returns {string | null} Discord guild snowflake, or null if no fixed mapping
 */
export function preferredHostGuildIdForCreator(discordId) {
  if (discordId == null || discordId === "") return null;
  const id = String(discordId).trim();
  return HOST_GUILD_BY_CREATOR_DISCORD_ID[id] || null;
}
