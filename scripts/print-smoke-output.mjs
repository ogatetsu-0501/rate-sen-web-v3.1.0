import { mkdtemp, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function renderFixturePdf({ run, chrome, stem, webPage, label }) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const profile = await mkdtemp(stem + "-profile-");
    const pdf = join(profile, "fixture.pdf");
    const diagnostic = `${label}, Chrome PDF attempt ${attempt}/2`;
    let stderr;
    try {
      ({ stderr } = await run(chrome, [
        "--headless", "--no-first-run", "--disable-background-networking", "--no-proxy-server",
        "--disable-gpu", "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND",
        "--user-data-dir=" + profile, "--no-pdf-header-footer",
        "--print-to-pdf=" + pdf, pathToFileURL(webPage).href,
      ], { timeout: 35000 }));
    } catch (error) {
      throw new Error(`${diagnostic}: Chrome failed (${error.code ?? error.signal ?? error.message}); stderr: ${String(error.stderr ?? "").slice(-2000)}`, { cause: error });
    }
    let info;
    try {
      info = await stat(pdf);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const message = `${diagnostic}: Chrome exited 0 without creating a PDF; stderr: ${String(stderr ?? "").slice(-2000)}`;
      if (attempt === 2) throw new Error(message, { cause: error });
      process.stderr.write(message + "; retrying with a fresh profile\n");
      continue;
    }
    if (!info.isFile() || info.size === 0) throw new Error(`${diagnostic}: Chrome produced an empty or non-file PDF`);
    return pdf;
  }
}
