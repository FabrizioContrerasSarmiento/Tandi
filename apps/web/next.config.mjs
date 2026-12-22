const api = process.env.API_INTERNAL_URL || "http://127.0.0.1:8080";
export default {
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: api + "/api/:path*" }];
  },
};
