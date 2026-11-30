import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const HEAVY_LIBRARIES = [
  '@react-three/*',
  'gsap',
  'gsap/*',
  'framer-motion',
  'motion',
  'motion/*',
  'tone',
  'howler',
  'pixi.js',
  '@pixi/*',
];

const THREE_RUNTIME_REGEX = '^three(/.*)?$';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'public/decoders/**']),
  {
    name: 'qasr/core-zero-dependencies',
    files: ['src/core/**/*.ts', 'src/core/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react/*',
                'react-dom',
                'react-dom/*',
                'next',
                'next/*',
                '@/app/*',
                '@/engine/*',
                '@engine/*',
                '@/registry/*',
                '@registry/*',
                '@/chambers/*',
                '@chambers/*',
                '@/shared/*',
                '@shared/*',
                ...HEAVY_LIBRARIES,
              ],
              message:
                'src/core must remain pure TypeScript with zero React, Next.js, heavy library, or upper-layer dependencies.',
            },
            {
              regex: THREE_RUNTIME_REGEX,
              message:
                'src/core must remain pure TypeScript with zero React, Next.js, heavy library, or upper-layer dependencies.',
            },
          ],
        },
      ],
    },
  },
  {
    name: 'qasr/layout-zero-engine-or-chambers',
    files: ['src/app/layout.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/chambers/*', '@chambers/*', '@/engine/*', '@engine/*', ...HEAVY_LIBRARIES],
              message:
                'Root layout must never import chambers, engine modules, or heavy libraries.',
            },
            {
              regex: THREE_RUNTIME_REGEX,
              message:
                'Root layout must never import chambers, engine modules, or heavy libraries.',
            },
          ],
        },
      ],
    },
  },
  {
    name: 'qasr/no-heavy-eager-imports',
    files: [
      'src/app/**/*.ts',
      'src/app/**/*.tsx',
      'src/shared/**/*.ts',
      'src/shared/**/*.tsx',
      'src/registry/**/*.ts',
      'src/registry/**/*.tsx',
      'src/engine/**/*.ts',
      'src/engine/**/*.tsx',
    ],
    ignores: ['src/engine/isolation/**', 'src/engine/three/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: HEAVY_LIBRARIES,
              message:
                'Heavy libraries must never be imported outside src/engine/isolation/* or src/engine/three/loader.ts. Load them lazily via library-guard.ts.',
            },
            {
              regex: THREE_RUNTIME_REGEX,
              message:
                'Heavy libraries must never be imported outside src/engine/isolation/* or src/engine/three/loader.ts. Load them lazily via library-guard.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    name: 'qasr/three-runtime-isolation',
    files: ['src/engine/three/**/*.ts', 'src/engine/three/**/*.tsx'],
    ignores: ['src/engine/three/loader.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: HEAVY_LIBRARIES,
              allowTypeImports: true,
              message:
                'Runtime Three.js imports are only permitted in src/engine/three/loader.ts via loadIsolatedLibrary. Use type-only imports and load through loader.ts.',
            },
            {
              regex: THREE_RUNTIME_REGEX,
              allowTypeImports: true,
              message:
                'Runtime Three.js imports are only permitted in src/engine/three/loader.ts via loadIsolatedLibrary. Use type-only imports and load through loader.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    name: 'qasr/registry-no-eager-chambers',
    files: ['src/registry/**/*.ts', 'src/registry/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/chambers/*', '@chambers/*', '../chambers/*', '../../chambers/*'],
              message:
                'Registry must never statically import chamber modules. Use lazy () => import(...) factories in manifest.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    name: 'qasr/chamber-hard-isolation',
    files: ['src/chambers/**/*.ts', 'src/chambers/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/app/*',
                '@/registry/*',
                '@registry/*',
                '@/chambers/*',
                '@chambers/*',
                '../**',
                ...HEAVY_LIBRARIES,
              ],
              message:
                'Chambers are strictly isolated: never import other chambers, app, registry, or direct heavy libraries (use @engine/isolation/library-guard).',
            },
            {
              regex: THREE_RUNTIME_REGEX,
              message:
                'Chambers are strictly isolated: never import other chambers, app, registry, or direct heavy libraries (use @engine/isolation/library-guard or @engine/three/*).',
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
