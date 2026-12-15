export default {
  displayName: 'web',
  preset: '../../tooling/jest/jest.preset.cjs',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  transform: {
    // Plain JS (jest.setup.js, and the ESM-only packages un-ignored below) goes through
    // ts-jest too, which compiles it to CommonJS. The web tsconfig has no allowJs, so this
    // entry turns it on; without it ts-jest passes JS through untranspiled and `import` /
    // `export` fail. Listed first: Jest uses the first pattern that matches.
    '^.+\\.(js|mjs)$': ['ts-jest', { tsconfig: { allowJs: true } }],
    '^.+\\.(ts|tsx|js|jsx|mjs)$': 'ts-jest',
  },
  // Same idea as the api's config: these ship ESM only (reached via @packages/contracts →
  // @reharik/smart-enum → case-anything), so they must be transformed, not ignored.
  transformIgnorePatterns: ['node_modules/(?!(@reharik/smart-enum|case-anything)/)'],
  globals: {
    'ts-jest': {
      useESM: true,
      tsconfig: '<rootDir>/tsconfig.spec.json',
    },
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'mjs'],
  moduleNameMapper: {
    '^@packages/contracts$': '<rootDir>/../../packages/foundation/contracts/src/index.ts',
    '^@packages/infrastructure/email$':
      '<rootDir>/../../packages/foundation/infrastructure/src/utilities/emailHelpers.ts',
  },
  coverageDirectory: '<rootDir>/coverage',
  setupFiles: [],
  testMatch: ['**/src/tests/**/*.tests.ts', '**/src/tests/**/*.tests.tsx'],
};
