import GitHubConnections from './GitHubConnections';

// Settings and Toolbox share the same account flow.
export default function RepositoryConnections({ manageAccounts = false }: { manageAccounts?: boolean }) {
  return <GitHubConnections allowLogin manageAccounts={manageAccounts} />;
}
