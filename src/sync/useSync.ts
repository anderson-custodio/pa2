import { useSyncExternalStore } from 'react';
import { SyncState, getSyncState, subscribeSync } from './controller';

export const useSyncState = (): SyncState => useSyncExternalStore(subscribeSync, getSyncState);
