import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep standalone output for Hostinger/local builds. Vercel injects a Next
  // adapter and does not consume the standalone bundle; Next 16.3 currently
  // fails when both modes are enabled because the adapter omits root NFT files.
  output: process.env.VERCEL ? undefined : 'standalone',
  // Allow large body for slip uploads later
  experimental: {
    serverActions: { bodySizeLimit: '10mb' },
  },
};

export default withNextIntl(nextConfig);
