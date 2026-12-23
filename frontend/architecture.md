# Frontend architecture

React and TypeScript use the HTTP facade in src/services/api.ts and httpApi.ts. Changes invalidate live queries through BroadcastChannel and server revision polling. PostgreSQL is the persistent store.
