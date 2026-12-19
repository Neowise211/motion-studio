// BYOA: one adapter contract for every agent, and one tool registry shared by MCP and in-process agents.
// Owner: lane H (BYOA).

export { cli } from './adapters/cli';
export * from './adapters/mock';
export * from './adapters/openai';
export * from './contract';
export * from './failures';
export * from './port';
export * from './tools';
