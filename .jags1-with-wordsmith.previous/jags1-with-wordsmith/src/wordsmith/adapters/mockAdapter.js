// Development mock is NOT included in this package.
// The development kit (wordsmith-dev-kit) provides the real mock. It is never deployed.
export function createMockAdapter() {
  throw new Error("The development mock is not included in this build.");
}
