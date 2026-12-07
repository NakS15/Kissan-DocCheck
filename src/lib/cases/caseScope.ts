export type CaseOrganizationScope = {
  farmerId?: string;
  farmer: {
    is: {
      organisationId: string;
    };
  };
};

export function caseOrganizationScope(organisationId: string, farmerId?: string): CaseOrganizationScope {
  return { farmer: { is: { organisationId } }, ...(farmerId === undefined ? {} : { farmerId }) };
}

export async function findCaseForOrganization<T>(
  findFirst: (args: { where: CaseOrganizationScope & { id: string } }) => Promise<T | null>,
  caseId: string,
  organisationId: string,
  farmerId?: string,
): Promise<T | null> {
  return findFirst({
    where: { id: caseId, ...caseOrganizationScope(organisationId, farmerId) },
  });
}
