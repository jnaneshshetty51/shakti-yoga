/** Only these entry points can be resumed after authentication. */
const routes = {
  everyday: "/info/everyday",
  consult: "/book-consult",
  assessment: "/therapy-intake",
  family: "/family",
} as const;

export type AuthIntent = keyof typeof routes;

export function getAuthIntent(value: unknown): AuthIntent | undefined {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(routes, value) ? value as AuthIntent : undefined;
}

export function routeAfterAuth(value: unknown) {
  const intent = getAuthIntent(value);
  return intent ? routes[intent] : "/(tabs)";
}

export function authIntentHint(value: unknown): string | undefined {
  switch (getAuthIntent(value)) {
    case "everyday": return "You’ll return to Everyday Yoga after signing in.";
    case "consult": return "You’ll return to consultation times after signing in.";
    case "assessment": return "You’ll continue to the yoga therapy assessment after signing in.";
    case "family": return "You’ll return to the Family invite screen after signing in.";
    default: return undefined;
  }
}
