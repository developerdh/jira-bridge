export interface ServerAddress {
  host: string;
  port: number;
}

export interface TransportAdapter {
  start(): Promise<void>;
  stop(): Promise<void>;
  getAddress(): ServerAddress | undefined;
}
