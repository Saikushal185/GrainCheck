import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const site = new URL("../docs/", import.meta.url);
const text = (file) => readFileSync(new URL(file, site), "utf8");

test("dashboard and demo assets resolve from the public directory", () => {
  for (const page of ["index.html", "demo.html", "assets/app.js", "assets/style.css"]) {
    const contents = text(page);
    const base = page.endsWith(".css") ? new URL(page, site) : site;
    const links = /(?:href="|src="|poster="|fetch\("|url\()([^"')\s]+)\b/g;
    for (const [, path] of contents.matchAll(links)) {
      if (/^(?:https?:|#|\.\/api\/|\$)/.test(path)) continue;
      const target = new URL(path, base);
      assert.ok(target.href.startsWith(site.href) && existsSync(target), page + " references " + path);
    }
  }
});

test("sitemap and share previews match the public dashboard and video", () => {
  const origin = "https://graincheck.pages.dev/";
  for (const [file, path] of [["index.html", ""], ["demo.html", "demo"]]) {
    const html = text(file);
    assert.ok(html.includes('href="' + origin + path + '"'));
    assert.ok(html.includes('content="' + origin + path + '"'));
    assert.ok(html.includes('content="' + origin + 'assets/preview.png"'));
    assert.ok(text("sitemap.xml").includes("<loc>" + origin + path + "</loc>"));
  }
});

test("relative documentation links and npm entry points exist", () => {
  const root = new URL("../", site);
  for (const file of ["README.md", "reports/BENCHMARK.md", "pilot/README.md", "pilot/RESULTS.md"]) {
    const doc = new URL(file, root);
    for (const [, link] of readFileSync(doc, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(link)) continue;
      assert.ok(existsSync(new URL(link, doc)), file + " references " + link);
    }
  }
  for (const cmd of Object.values(JSON.parse(text("../package.json")).scripts)) {
    const entry = cmd.match(/^node ([\w./-]+\.js)\b/);
    if (entry) assert.ok(existsSync(new URL(entry[1], root)), cmd);
  }
});
