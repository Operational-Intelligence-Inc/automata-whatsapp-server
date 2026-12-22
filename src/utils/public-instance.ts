/** Fields that hold a credential, per relation fetchInstances includes. */
const SECRET_FIELDS = {
  Chatwoot: 'token',
  Proxy: 'password',
  Setting: 'wavoipToken',
} as const;

function without<T extends Record<string, any> | null | undefined>(relation: T, field: string): T {
  if (!relation) return relation;
  const copy = { ...relation };
  delete copy[field];
  return copy;
}

/**
 * An instance as fetchInstances returns it when AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES is off: without the
 * instance token, and without the credentials of the integrations included with it (Chatwoot token, proxy
 * password, Wavoip token). Everything else is kept.
 */
export function withoutInstanceSecrets<T extends Record<string, any>>(instance: T): T {
  const copy: Record<string, any> = { ...instance };
  delete copy.token;
  for (const [relation, field] of Object.entries(SECRET_FIELDS)) {
    if (relation in copy) copy[relation] = without(copy[relation], field);
  }
  return copy as T;
}
