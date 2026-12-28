// Workspace keys as Orca's scoped parser reads them (shared/workspace/identity/workspace-scope.ts).
// A folder workspace is `folder:<id>`; a worktree is its bare id.
export const folderWorkspaceKey = (folderWorkspaceId: string): string => `folder:${folderWorkspaceId}`
