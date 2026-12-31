import { cpSync, readFileSync, writeFileSync } from "node:fs";
const host = process.env.SITE_URL || "speakswise.com";
const site = (host.startsWith("http") ? host : "https://" + host).replace(/\/$/, "");
cpSync("public", "dist", { recursive: true });
for (const f of ["index.html", "robots.txt", "sitemap.xml"])
  writeFileSync("dist/" + f, readFileSync("dist/" + f, "utf8").replaceAll("__SITE__", site));
