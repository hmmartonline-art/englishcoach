import { cpSync, readFileSync, writeFileSync } from "node:fs";
const host = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || "localhost:3000";
const site = (host.startsWith("http") ? host : "https://" + host).replace(/\/$/, "");
cpSync("public", "dist", { recursive: true });
for (const f of ["index.html", "robots.txt", "sitemap.xml"])
  writeFileSync("dist/" + f, readFileSync("dist/" + f, "utf8").replaceAll("__SITE__", site));
