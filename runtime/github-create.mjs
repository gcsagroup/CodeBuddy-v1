// POST /user/repos uses whichever gh account is active at execution time.
// Pin the intended owner in the mutation itself, including across processes.
export function createPrivateRepoFields(ownerNodeId, name) {
  if (typeof ownerNodeId !== "string" || !ownerNodeId.trim()) throw Error("GitHub account changed");
  const query = `mutation($owner: ID!, $name: String!) {
    createRepository(input: {ownerId: $owner, name: $name, visibility: PRIVATE}) {
      repository { databaseId nameWithOwner isPrivate owner { ... on User { databaseId } } }
    }
  }`;
  return ["-f", "query=" + query, "-f", "owner=" + ownerNodeId, "-f", "name=" + name,
    "--jq", ".data.createRepository.repository | {id: .databaseId, full_name: .nameWithOwner, private: .isPrivate, ownerId: .owner.databaseId}"];
}
