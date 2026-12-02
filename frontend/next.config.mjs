/** @type {import("next").NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: true,
  async redirects() {
    return [{ source: "/browser", destination: "/lite", permanent: true }];
  },
};

export default nextConfig;
