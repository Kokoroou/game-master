import { githubProvider } from "./github";
import { googleProvider } from "./google";
import type { ProviderRegistry } from "./types";

export const defaultProviders: ProviderRegistry = (env) => ({
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { google: googleProvider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET) }
    : {}),
  ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? { github: githubProvider(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET) }
    : {}),
});
