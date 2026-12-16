import { build } from "vite";
for (const key in process.env) if (key.startsWith("VITE_")) delete process.env[key];
Object.assign(process.env, {
  VITE_FIREBASE_API_KEY: "demo-api-key",
  VITE_FIREBASE_AUTH_DOMAIN: "demo-beyrate-isolated.invalid",
  VITE_FIREBASE_PROJECT_ID: "demo-beyrate-isolated",
  VITE_FIREBASE_STORAGE_BUCKET: "demo-beyrate-isolated.invalid",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "999999",
  VITE_FIREBASE_APP_ID: "demo-isolated",
  VITE_WORKSPACE_ENTRY_PATH: "/fixture-workspace",
  VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL: "https://fixture.invalid",
  VITE_STATIC_PLAYER_AUTH_ENABLED: "true",
  VITE_DATA_SITE_BASE_URL: "https://fixture.invalid",
});
if (!process.env.E2E_SITE_DIR) throw Error("Set the disposable E2E_SITE_DIR");
let changed = 0;
await build({
  configFile: "vite.workspace.config.ts",
  envFile: false,
  build: { outDir: process.env.E2E_SITE_DIR, emptyOutDir: false },
  plugins: [
    {
      name: "loopback-only",
      enforce: "pre",
      transform(src, id) {
        if (!id.endsWith("/lib/firebase/clients.ts")) return;
        if (!src.includes("const siteKey =")) throw Error("Firebase client initialization changed");
        changed++;
        return (
          'import {connectAuthEmulator} from "firebase/auth";import {connectFirestoreEmulator} from "firebase/firestore";\n' +
          src.replace(
            "const siteKey =",
            `if (app.options.projectId !== "demo-beyrate-isolated" || location.hostname!=="127.0.0.1") throw Error("Not a local demo");
 connectAuthEmulator(auth,"http://127.0.0.1:19099",{disableWarnings:true});
 connectFirestoreEmulator(database,"127.0.0.1",18089);
 const siteKey =`,
          )
        );
      },
    },
  ],
});
if (changed !== 1) throw Error("Missing emulator wiring");
await build({configFile:"vite.public.config.ts",envFile:false,build:{outDir:process.env.E2E_SITE_DIR+"/public",emptyOutDir:true}});
