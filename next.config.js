/** @type {import('next').NextConfig} */
if (process.env.NODE_ENV === "development" && process.env.INSTAGRAM_INBOX_ENABLED === undefined) {
  process.env.INSTAGRAM_INBOX_ENABLED = "true";
}
const nextConfig = {
  // The merge workflow already checks all TypeScript and generated route types.
  // Keep normal development and deployment builds typechecked.
  ...(process.env.CI === 'true' && process.env.IMENU_CI_TYPECHECKED === '1' ? { typescript: { ignoreBuildErrors: true } } : {}),
  // Local QA worktrees share a dependency cache outside their individual roots.
  ...(process.env.IMENU_QA_TURBOPACK_ROOT ? { turbopack: { root: process.env.IMENU_QA_TURBOPACK_ROOT } } : {}),
  // Enable standalone only for the VPS prebuilt release; leave other deployments unchanged.
  ...(process.env.IMENU_STANDALONE_BUILD === '1' ? { output: 'standalone' } : {}),
  serverExternalPackages: ['ogg-opus-decoder', 'ffmpeg-static', '@hyzyla/pdfium'],
  outputFileTracingIncludes: {
    '/api/scan-menu': ['./node_modules/@hyzyla/pdfium/dist/pdfium.wasm'],
    '/api/menu/item-video': ['./node_modules/ffmpeg-static/ffmpeg*'],
  },
  images: {
    // Serve stored images directly from Supabase Storage.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.imenuapp.com.br',
        pathname: '/storage/v1/object/public/**',
      },
    ],
    minimumCacheTTL: 86400,
  },
  async headers() {
    return [
      {
        // This page's metadata can stream after </head>. Also declare the canonical in HTTP.
        source: '/cardapio-digital',
        headers: [{ key: 'Link', value: '<https://www.imenuapp.com.br/cardapio-digital>; rel="canonical"' }]
      },
      {
        source: '/afiliados/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]
      }
    ];
  },
  async redirects() {
    return [
      {
        source: '/testar-robo',
        destination: '/?testar-robo=1',
        permanent: false
      },
      {
        source: '/restaurante/dados/termos-e-condicoes',
        destination: '/restaurante/dados/termos',
        permanent: true
      },
      {
        source: '/painel/automacoes',
        destination: '/painel/marketing',
        permanent: true
      },
      {
        source: '/saborosas-massas-947',
        destination: '/saborosas-massas',
        permanent: false
      }
    ]
  }
};

// Sentry's build wrapper and source-map upload are disabled.
module.exports = nextConfig;
