export default {
  displayName: 'web',
  preset: '../../tooling/jest/jest.preset.cjs',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  transform: {
    '^.+\\.(ts|tsx|js|jsx|mjs)$': 'ts-jest',
  },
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
