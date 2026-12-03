/**
 * One-off: post "registration opens soon" to all configured Discord announcement channels.
 * Run on Fly: fly ssh console -a bux-poker -C "node /app/server/scripts/post-reg-soon-announcement.mjs"
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const candidateClients = [
  join(__dirname, "../.prisma/client/index.js"),
  "/app/server/.prisma/client/index.js",
];
const clientPath = candidateClients.find((p) => existsSync(p));
if (!clientPath) {
  console.error("Prisma client not found");
  process.exit(1);
}
const { PrismaClient } = await import(pathToFileURL(clientPath).href);

const token = String(process.env.DISCORD_BOT_TOKEN || "").trim();
if (!token) {
  console.error("Missing DISCORD_BOT_TOKEN");
  process.exit(1);
}

const REG_TS = Math.floor(new Date("2026-12-03T01:00:00.000Z").getTime() / 1000);
const START_TS = Math.floor(new Date("2026-12-03T02:00:00.000Z").getTime() / 1000);
const CJT_LOGO =
  "https://static.datapi.jup.ag/token-icons/aa98b26f7eda7627d55a0fd5c1a8f90ed230049c330f7afb2a7338e859eee7ed.webp";

const embed = {
  title: "⏰ SLOTTO week 5 — registration opens soon",
  description:
    "Registration opens soon. Watch for the **Register** post — you can only register with the Discord **Register** button.",
  color: 0xc4a574,
  thumbnail: { url: CJT_LOGO },
  fields: [
    {
      name: "Registration Opens",
      value: `<t:${REG_TS}:F> (<t:${REG_TS}:R>)`,
      inline: false,
    },
    {
      name: "Game Start",
      value: `<t:${START_TS}:F> (<t:${START_TS}:R>)`,
      inline: false,
    },
    {
      name: "Prizes",
      value:
        "**1st:** 260,000 CJT (Crouton Jones Token)\n" +
        "**2nd:** 130,000 CJT (Crouton Jones Token)\n" +
        "**3rd:** 65,000 CJT (Crouton Jones Token)",
      inline: false,
    },
    {
      name: "Home screen app",
      value:
        "If you saved BUX Poker to your home screen, **fully close the app and reopen it** so you pick up the latest updates before registering / playing.",
      inline: false,
    },
  ],
  footer: { text: "BUX Poker · SLOTTO week 5" },
  timestamp: new Date().toISOString(),
};

const payload = {
  content: "@everyone",
  allowed_mentions: { parse: ["everyone"] },
  embeds: [embed],
};

const prisma = new PrismaClient();

async function postToChannel(channelId, serverName) {
  const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`FAIL ${serverName} (${channelId}): ${res.status} ${text.slice(0, 200)}`);
    return false;
  }
  let id = "?";
  try {
    id = JSON.parse(text)?.id || "?";
  } catch {
    /* ignore */
  }
  console.log(`OK ${serverName} message=${id}`);
  return true;
}

try {
  const servers = await prisma.discordServer.findMany({
    where: {
      enabled: true,
      setupCompleted: true,
      announcementChannelId: { not: null },
    },
    select: {
      serverName: true,
      announcementChannelId: true,
    },
  });
  console.log(`Posting to ${servers.length} server(s)...`);
  let ok = 0;
  for (const s of servers) {
    if (await postToChannel(s.announcementChannelId, s.serverName || "unknown")) ok += 1;
  }
  console.log(`Done: ${ok}/${servers.length} posted`);
  if (ok < servers.length) process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
