export interface OrganizationQuorumMember {
  readonly privyUserId?: string;
  readonly publicKey?: string;
}

export interface CreateOrganizationQuorumInput {
  readonly displayName: string;
  readonly members: readonly OrganizationQuorumMember[];
  readonly authorizationThreshold: number;
  readonly idempotencyKey: string;
}

export interface OrganizationQuorum {
  readonly id: string;
  readonly authorizationThreshold: number;
}

export interface CreateProviderOrganizationInput {
  readonly displayName: string;
  readonly defaultKeyQuorumId: string;
  readonly idempotencyKey: string;
}

export interface OrganizationProvider {
  readonly provider: string;
  createKeyQuorum(input: CreateOrganizationQuorumInput): Promise<OrganizationQuorum>;
  createOrganization(input: CreateProviderOrganizationInput): Promise<string>;
}
