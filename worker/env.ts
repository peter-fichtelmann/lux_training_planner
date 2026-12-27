export interface Env {
  DB: D1Database;
  TEAM_PASSWORD: string;
  SESSION_SECRET: string;
}

export interface AppEnv {
  Bindings: Env;
  Variables: { trainer: string };
}
