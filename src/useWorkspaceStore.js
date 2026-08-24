import { useCallback, useEffect, useState } from 'react';
import { supabase, supabaseConfigured } from './supabase.js';
import { isWomensFootball, mensFootballOnly } from '../shared/footballFilters.js';

const LEGACY_STORAGE_KEY = 'lxdl-workspace-v2';
const workspaceKey = userId => `lxdl-workspace-v3:${userId || 'guest'}`;

function readLocalWorkspace(key = workspaceKey()) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? mensFootballOnly(value) : [];
  } catch {
    return [];
  }
}

function storeLocalWorkspace(items, key = workspaceKey()) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

function uniqueMatches(items) {
  return [...new Map(mensFootballOnly(items).map(item => [String(item.id), item])).values()];
}

function cloudRow(workspaceId, match) {
  if (isWomensFootball(match)) return null;
  const fixtureId = Number(match.providerId ?? match.id);
  if (!Number.isSafeInteger(fixtureId)) return null;
  return {
    workspace_id: workspaceId,
    fixture_id: fixtureId,
    market: 'general',
    selection: 'shortlist',
    snapshot: match,
  };
}

export function useWorkspaceStore() {
  const [items, setItems] = useState(() => readLocalWorkspace(workspaceKey()));
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileReady, setProfileReady] = useState(!supabaseConfigured);
  const [authReady, setAuthReady] = useState(!supabaseConfigured);
  const [cloudWorkspaceId, setCloudWorkspaceId] = useState(null);
  const [syncState, setSyncState] = useState(supabaseConfigured ? 'connecting' : 'local');
  const [syncError, setSyncError] = useState('');

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setUser(data.session?.user || null);
      setAuthReady(true);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(session?.user || null);
      setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !user) {
      setProfile(null);
      setProfileReady(true);
      return undefined;
    }
    let active = true;
    setProfileReady(false);
    supabase.from('profiles').select('display_name,role').eq('id', user.id).single()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setProfile({ display_name: user.user_metadata?.display_name || 'LX Member', role: 'member' });
          setSyncError(error.message);
        } else {
          setProfile(data);
        }
        setProfileReady(true);
      });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    if (!authReady || (user && !profileReady)) return undefined;
    if (!supabase || !user) {
      setCloudWorkspaceId(null);
      setItems(readLocalWorkspace(workspaceKey()));
      setSyncState(supabaseConfigured ? 'signed-out' : 'local');
      return undefined;
    }

    let active = true;
    const sync = async () => {
      setSyncState('syncing');
      setSyncError('');
      try {
        const userStorageKey = workspaceKey(user.id);
        setItems(readLocalWorkspace(userStorageKey));
        let { data: workspace, error } = await supabase
          .from('workspaces')
          .select('id')
          .eq('user_id', user.id)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (error) throw error;

        if (!workspace) {
          const created = await supabase
            .from('workspaces')
            .insert({ user_id: user.id, name: 'My LX Workspace' })
            .select('id')
            .single();
          if (created.error) throw created.error;
          workspace = created.data;
        }

        const cloud = await supabase
          .from('workspace_matches')
          .select('snapshot')
          .eq('workspace_id', workspace.id)
          .order('created_at', { ascending: true });
        if (cloud.error) throw cloud.error;

        const localItems = uniqueMatches([
          ...readLocalWorkspace(userStorageKey),
          ...readLocalWorkspace(workspaceKey()),
          ...(profile?.role === 'owner' ? readLocalWorkspace(LEGACY_STORAGE_KEY) : []),
        ]);
        const merged = uniqueMatches([
          ...(cloud.data || []).map(row => row.snapshot).filter(Boolean),
          ...localItems,
        ]);
        const rows = merged.map(match => cloudRow(workspace.id, match)).filter(Boolean);
        if (rows.length) {
          const upload = await supabase
            .from('workspace_matches')
            .upsert(rows, { onConflict: 'workspace_id,fixture_id,market,selection' });
          if (upload.error) throw upload.error;
        }

        if (!active) return;
        setCloudWorkspaceId(workspace.id);
        setItems(merged);
        storeLocalWorkspace(merged, userStorageKey);
        setSyncState('synced');
      } catch (error) {
        if (!active) return;
        setSyncState('error');
        setSyncError(error.message || 'Cloud sync failed');
      }
    };

    sync();
    return () => { active = false; };
  }, [authReady, profileReady, profile?.role, user?.id]);

  const addMatch = useCallback(match => {
    if (isWomensFootball(match)) return;
    const savedMatch = { ...match, savedAt: match.savedAt || new Date().toISOString(), decision: match.decision || 'watch', note: match.note || '' };
    setItems(current => {
      if (current.some(item => String(item.id) === String(match.id))) return current;
      const next = [...current, savedMatch];
      storeLocalWorkspace(next, workspaceKey(user?.id));
      return next;
    });

    if (supabase && user && cloudWorkspaceId) {
      const row = cloudRow(cloudWorkspaceId, savedMatch);
      if (row) {
        setSyncState('syncing');
        supabase.from('workspace_matches')
          .upsert(row, { onConflict: 'workspace_id,fixture_id,market,selection' })
          .then(({ error }) => {
            if (error) {
              setSyncError(error.message);
              setSyncState('error');
            } else {
              setSyncError('');
              setSyncState('synced');
            }
          });
      }
    }
  }, [cloudWorkspaceId, user]);

  const updateMatch = useCallback((id, patch) => {
    const match = items.find(item => String(item.id) === String(id));
    if (!match) return;
    const updated = { ...match, ...patch, updatedAt: new Date().toISOString() };
    setItems(current => {
      const next = current.map(item => String(item.id) === String(id) ? updated : item);
      storeLocalWorkspace(next, workspaceKey(user?.id));
      return next;
    });
    if (supabase && user && cloudWorkspaceId) {
      const row = cloudRow(cloudWorkspaceId, updated);
      if (row) {
        setSyncState('syncing');
        supabase.from('workspace_matches')
          .upsert(row, { onConflict: 'workspace_id,fixture_id,market,selection' })
          .then(({ error }) => {
            if (error) {
              setSyncError(error.message);
              setSyncState('error');
            } else {
              setSyncError('');
              setSyncState('synced');
            }
          });
      }
    }
  }, [cloudWorkspaceId, items, user]);

  const removeMatch = useCallback(id => {
    setItems(current => {
      const next = current.filter(item => String(item.id) !== String(id));
      storeLocalWorkspace(next, workspaceKey(user?.id));
      return next;
    });

    const fixtureId = Number(id);
    if (supabase && user && cloudWorkspaceId && Number.isSafeInteger(fixtureId)) {
      setSyncState('syncing');
      supabase.from('workspace_matches')
        .delete()
        .eq('workspace_id', cloudWorkspaceId)
        .eq('fixture_id', fixtureId)
        .eq('market', 'general')
        .eq('selection', 'shortlist')
        .then(({ error }) => {
          if (error) {
            setSyncError(error.message);
            setSyncState('error');
          } else {
            setSyncError('');
            setSyncState('synced');
          }
        });
    }
  }, [cloudWorkspaceId, user]);

  const signIn = useCallback(async ({ email, password, expectedRole = 'member' }) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const result = await supabase.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    const profileResult = await supabase.from('profiles').select('display_name,role').eq('id', result.data.user.id).single();
    if (profileResult.error) throw profileResult.error;
    if (expectedRole === 'owner' && profileResult.data.role !== 'owner') {
      await supabase.auth.signOut();
      throw new Error('That account is an LX Member account. Boss LX access requires the owner account.');
    }
    setProfile(profileResult.data);
    return { ...result.data, profile: profileResult.data };
  }, []);

  const signUp = useCallback(async ({ email, password, displayName }) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const result = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName || 'LX Member' },
        emailRedirectTo: `${window.location.origin}/`,
      },
    });
    if (result.error) throw result.error;
    if (result.data.user && result.data.session) {
      const profileResult = await supabase.from('profiles').select('display_name,role').eq('id', result.data.user.id).single();
      if (!profileResult.error) setProfile(profileResult.data);
      return { ...result.data, profile: profileResult.data || null };
    }
    return result.data;
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }, []);

  return {
    items,
    addMatch,
    updateMatch,
    removeMatch,
    user,
    profile,
    profileReady,
    role: profile?.role || 'member',
    authReady,
    configured: supabaseConfigured,
    syncState,
    syncError,
    signIn,
    signUp,
    signOut,
  };
}
