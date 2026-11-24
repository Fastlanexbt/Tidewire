// Runs once when the Next.js server starts. Validates the environment so a bad .env fails
// loudly at boot instead of on the first request. Node-only code lives in a separate file so
// the Edge bundle never sees it.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { assertWebEnvAtBoot } = await import('./instrumentation.node');
    assertWebEnvAtBoot();
  }
}
