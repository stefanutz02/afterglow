import type { NextConfig } from "next";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("./package.json", "utf8"));

// Static export: `npm run build` writes plain HTML/CSS/JS to out/, which is uploaded to DirectAdmin.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true, // /rezultat/ -> rezultat/index.html, works on Apache without rewrites
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_VERSION: pkg.version },
};

export default nextConfig;
