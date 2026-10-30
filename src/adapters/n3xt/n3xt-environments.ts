/**
 * N3XT environment hosts. The project ids are the public OAuth clients from
 * N3XT's getting-started guide, not Rheza credentials.
 */
export type N3xtEnvironmentName = 'beta' | 'omega' | 'production';

export interface N3xtEnvironment {
  readonly name: N3xtEnvironmentName;
  readonly apiBaseUrl: string;
  readonly tokenUrl: string;
}

export const N3XT_ENVIRONMENTS: Record<N3xtEnvironmentName, N3xtEnvironment> = {
  beta: {
    name: 'beta',
    apiBaseUrl: 'https://openapi.beta.n3xt.io',
    tokenUrl:
      'https://authn.beta.n3xt.io/v1/public/project-live-be6ec096-cf27-46da-beb7-972694d93bd7/oauth2/token',
  },
  omega: {
    name: 'omega',
    apiBaseUrl: 'https://openapi.omega.n3xt.io',
    tokenUrl:
      'https://authn.omega.n3xt.io/v1/public/project-live-de7756b9-28e0-4619-860d-beb1d0d7546d/oauth2/token',
  },
  production: {
    name: 'production',
    apiBaseUrl: 'https://openapi.n3xt.io',
    tokenUrl:
      'https://authn.n3xt.io/v1/public/project-live-30d1d27a-449d-4e3c-a7f0-2c051725bb0a/oauth2/token',
  },
};

export function n3xtEnvironment(name: N3xtEnvironmentName): N3xtEnvironment {
  return N3XT_ENVIRONMENTS[name];
}
