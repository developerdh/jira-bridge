import type { ConfigStore, JiraConnectionConfig } from '@jira-bridge/core';

export function createMcpConfigStore(connections: JiraConnectionConfig[]): ConfigStore {
  const list = [...connections];
  const byLowerName = new Map<string, JiraConnectionConfig>(
    list.map((conn) => [conn.name.toLowerCase(), conn]),
  );

  return {
    async getConnection(name: string): Promise<JiraConnectionConfig | undefined> {
      return byLowerName.get(name.toLowerCase());
    },
    async listConnections(): Promise<JiraConnectionConfig[]> {
      return [...list];
    },
    async getDefaultConnectionName(): Promise<string | undefined> {
      return list[0]?.name;
    },
  };
}
