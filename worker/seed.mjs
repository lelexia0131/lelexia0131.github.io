import { getPlatformProxy } from "wrangler";
import { migrate, seedCatalog } from "./local-data.mjs";

const { env: { DB, FILES }, dispose } = await getPlatformProxy({ remoteBindings: false, envFiles: [] });
try {
  await migrate(DB);
  if (!process.argv.includes("--schema-only")) {
    const count = await seedCatalog(DB, FILES);
    console.log(`Imported ${count} new files into local D1 and R2.`);
  }
} finally {
  await dispose();
}
