-- Host Discord server (community that created / hosts the tournament)
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "hostServerId" TEXT;

ALTER TABLE "Tournament" DROP CONSTRAINT IF EXISTS "Tournament_hostServerId_fkey";
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_hostServerId_fkey"
  FOREIGN KEY ("hostServerId") REFERENCES "DiscordServer"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "Tournament_hostServerId_idx" ON "Tournament"("hostServerId");
