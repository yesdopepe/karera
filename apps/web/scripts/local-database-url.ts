/** The login is public on purpose: this server listens on the loopback address only. */
export const localDatabaseUrl = (port: number, name: string) => `postgresql://karera:karera@127.0.0.1:${port}/${name}`;
