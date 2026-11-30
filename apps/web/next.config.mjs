const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:3001';

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@bothub/shared', '@bothub/formats'],
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` },
      { source: '/feeds/:path*', destination: `${apiOrigin}/feeds/:path*` },
      { source: '/health/ready', destination: `${apiOrigin}/health/ready` },
      { source: '/health', destination: `${apiOrigin}/health` },
    ];
  },
};

export default nextConfig;
