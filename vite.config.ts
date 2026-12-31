import path from 'path';
import checker from 'vite-plugin-checker';
import { loadEnv, defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

// ----------------------------------------------------------------------

const PORT = 8080;
const env = loadEnv('all', process.cwd());

const DEFAULT_AI_GATEWAY_URL =
  'https://us-central1-checkout-shop-b5bb3.cloudfunctions.net/aiGatewayHttp';
const DEFAULT_WALLET_GATEWAY_URL =
  'https://us-central1-checkout-shop-b5bb3.cloudfunctions.net/walletGatewayHttp';

function buildGatewayProxy(rawUrl: string) {
  const parsed = new URL(rawUrl);
  const basePath = parsed.pathname.replace(/\/$/, '');
  return {
    target: parsed.origin,
    changeOrigin: true,
    rewrite: (reqPath: string) => `${basePath}${reqPath}`,
  };
}

const aiGatewayProxy = buildGatewayProxy(env.VITE_AI_GATEWAY_URL || DEFAULT_AI_GATEWAY_URL);
const walletGatewayProxy = buildGatewayProxy(
  env.VITE_WALLET_GATEWAY_URL || DEFAULT_WALLET_GATEWAY_URL
);

const devGatewayProxy = {
  '^/p/[^/]+/llms\\.(txt|md)$': aiGatewayProxy,
  '^/llms(-full)?\\.txt$': aiGatewayProxy,
  '^/sitemap\\.xml$': aiGatewayProxy,
  '^/\\.well-known/mcp(/.*)?$': aiGatewayProxy,
  '^/mcp$': aiGatewayProxy,
  '/wallet': walletGatewayProxy,
};

export default defineConfig({
  // base: env.VITE_BASE_PATH,
  plugins: [
    react(),
    checker({
      typescript: true,
      eslint: {
        lintCommand: 'eslint "./src/**/*.{js,jsx,ts,tsx}"',
      },
      overlay: {
        position: 'tl',
        initialIsOpen: false,
      },
    }),
  ],
  resolve: {
    alias: [
      {
        find: /^~(.+)/,
        replacement: path.join(process.cwd(), 'node_modules/$1'),
      },
      {
        find: /^src(.+)/,
        replacement: path.join(process.cwd(), 'src/$1'),
      },
      {
        find: '@erp/core',
        replacement: path.join(process.cwd(), 'packages/erp-core/src/index.ts'),
      },
      {
        find: '@erp/design-tokens',
        replacement: path.join(process.cwd(), 'packages/design-tokens/src/index.ts'),
      },
    ],
  },
  server: { port: PORT, host: true, proxy: devGatewayProxy },
  preview: { port: PORT, host: true, proxy: devGatewayProxy },
});
