import { SupabaseClient } from '@supabase/supabase-js';
import { RemoteRepo, RemoteRow } from './engine';

const TABLE = 'pa2_sync';
const UNIQUE_VIOLATION = '23505';

export function supabaseRepo(client: SupabaseClient, device: string): RemoteRepo {
  return {
    async listVersions() {
      const { data, error } = await client.from(TABLE).select('id, version');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    async fetchRows(ids) {
      if (ids.length === 0) return [];
      const { data, error } = await client.from(TABLE).select('id, version, payload').in('id', ids);
      if (error) throw new Error(error.message);
      return (data ?? []) as RemoteRow[];
    },
    async insert(id, payload) {
      const { error } = await client.from(TABLE).insert({ id, payload, device });
      if (!error) return true;
      if (error.code === UNIQUE_VIOLATION) return false;
      throw new Error(error.message);
    },
    async update(id, expectedVersion, payload) {
      const { data, error } = await client
        .from(TABLE)
        .update({ payload, version: expectedVersion + 1, device, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('version', expectedVersion)
        .select('id');
      if (error) throw new Error(error.message);
      return (data?.length ?? 0) === 1;
    }
  };
}
