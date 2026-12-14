import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image copies `.next/standalone`, so the runtime build has to
  // emit it. Without this the image build fails at COPY.
  output: "standalone",
  reactStrictMode: true,

  // The same four headers the API sends, for the screens a browser actually
  // renders. `frame-ancestors 'none'` via X-Frame-Options stops the builder
  // from being framed into a clickjacking page; `nosniff` stops a JSON error
  // from being read as HTML; the referrer policy keeps a share token out of
  // whatever the page links to next.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
