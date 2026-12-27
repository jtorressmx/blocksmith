import { createContext } from 'react';

export const BlockNames = createContext<ReadonlyMap<string, string>>(new Map());
