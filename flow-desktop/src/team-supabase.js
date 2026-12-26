'use strict';
// The team server: a Supabase project set up with supabase/schema.sql.
const { createClient } = require('@supabase/supabase-js');

const TASK_COLS = 'id,team_id,assignee,title,notes,due,time,prio,status,created_by,created_at,updated_at,done_at';
const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
const PAGE = 1000;   // Supabase sends at most 1000 rows per request: read on until a short page
async function everyRow(query) {
  const out = [];
  for (let i = 0; ; i += PAGE) {
    const rows = must(await query().range(i, i + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
const LEADER_DONE_DAYS = 14;   // the Team view shows open cards and those finished in the last two weeks

// A renewal that failed for want of a network, not because the server refused it.
const isOffline = error => !!error && (error.name === 'AuthRetryableFetchError' || error.status === 0 || /fetch|network/i.test(error.message));

/**
 * @param {{url: string, key: string}} server
 * @param {{getItem: Function, setItem: Function, removeItem: Function}} storage where the login session is kept (encrypted)
 */
function supabaseBackend({ url, key }, storage) {
  // supabase-js renews the sign-in by this PC's clock. When that runs slow, the server calls the sign-in
  // expired first: renew it then, once for all waiting requests, and send the request again.
  let renewing = null, renewed = null;   // renewed: the last sign-in the server refused, and what replaced it
  async function fetchRenewing(input, init) {
    const res = await fetch(input, init);
    if (res.status !== 401 || !String(input).startsWith(`${url}/rest/`)) return res;
    const headers = new Headers(init.headers), used = headers.get('Authorization');
    // A request refused after the others already renewed the same sign-in only needs sending again.
    if (!renewed || renewed.from !== used) {
      renewing = renewing || sb.auth.refreshSession().finally(() => { renewing = null; });
      const { data, error } = await renewing;
      if (isOffline(error)) throw new TypeError('fetch failed');
      if (!data.session) return res;
      renewed = { from: used, to: `Bearer ${data.session.access_token}` };
    }
    headers.set('Authorization', renewed.to);
    return fetch(input, { ...init, headers });
  }
  const sb = createClient(url, key, {
    global: { fetch: fetchRenewing },
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'flow-team' },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  let uid = null, noPhotos = false;
  return {
    /** Signs in, or (unless create is false) makes the account the first time. Returns the user id. */
    async signIn(email, password, { create = true } = {}) {
      const a = await sb.auth.signInWithPassword({ email, password });
      if (!a.error) return (uid = a.data.user.id);
      if (!create || !/Invalid login credentials/i.test(a.error.message)) throw new Error(a.error.message);
      const b = await sb.auth.signUp({ email, password });
      if (b.error) throw new Error(/already registered/i.test(b.error.message) ? 'Invalid login credentials' : b.error.message);
      // With "Confirm email" on, signing up an email that already exists returns a user with no identities.
      if (!b.data.session && b.data.user && (b.data.user.identities || []).length === 0) throw new Error('Invalid login credentials');
      if (!b.data.session) throw new Error('Email not confirmed');
      return (uid = b.data.user.id);
    },
    /** The saved sign-in's user id, or null when there is none or the server refused it. Throws when offline. */
    async restore() {
      const { data, error } = await sb.auth.getSession();
      if (data.session) return (uid = data.session.user.id);
      // A refresh that failed for want of a network keeps the saved session: say so instead of "signed out".
      if (isOffline(error)) throw new Error('fetch failed');
      return (uid = null);
    },
    async signOut() { await sb.auth.signOut({ scope: 'local' }); },
    /** The team this account is in on this server, or null. (One team per project.) */
    async membership() {
      const [m] = must(await sb.from('members').select('team_id,role,name').eq('user_id', uid).limit(1));
      if (!m) return null;
      const [t] = must(await sb.from('teams').select('name').eq('id', m.team_id));
      return { team_id: m.team_id, team_name: t ? t.name : '', role: m.role, name: m.name };
    },
    createTeam: async (team, name) => must(await sb.rpc('create_team', { p_team: team, p_name: name })),
    joinTeam: async (code, name) => must(await sb.rpc('join_team', { p_code: code, p_name: name })),
    inviteCode: async teamId => must(await sb.rpc('invite_code', { p_team: teamId })),
    newInviteCode: async teamId => must(await sb.rpc('new_invite_code', { p_team: teamId })),
    // A team server set up before Flow 1.3 has no photo columns: then read without them.
    async members(teamId) {
      if (!noPhotos) {
        const r = await sb.from('members').select('user_id,name,role,joined_at,avatar_v').eq('team_id', teamId).order('joined_at');
        if (!r.error || !/avatar_v/.test(r.error.message || '')) return must(r);
        noPhotos = true;
      }
      return must(await sb.from('members').select('user_id,name,role,joined_at').eq('team_id', teamId).order('joined_at'));
    },
    avatars: async (teamId, ids) => must(await sb.from('members').select('user_id,avatar').eq('team_id', teamId).in('user_id', ids)),
    setAvatar: async (teamId, avatar, v) => must(await sb.from('members').update({ avatar, avatar_v: v }).eq('team_id', teamId).eq('user_id', uid)),
    rename: async (teamId, name) => must(await sb.from('members').update({ name }).eq('team_id', teamId).eq('user_id', uid)),
    // All of them: a card missing from this list would be taken off the member's board.
    myTasks: teamId => everyRow(() => sb.from('team_tasks').select(TASK_COLS).eq('team_id', teamId).eq('assignee', uid).is('deleted_at', null).order('created_at', { ascending: false }).order('id')),
    /** @param {{older?: boolean}} [o] older: also cards finished more than LEADER_DONE_DAYS ago */
    teamTasks: (teamId, { older = false } = {}) => {
      const since = new Date(Date.now() - LEADER_DONE_DAYS * 86400000).toISOString();
      return everyRow(() => {
        const q = sb.from('team_tasks').select(TASK_COLS).eq('team_id', teamId).is('deleted_at', null);
        return (older ? q : q.or(`status.neq.done,done_at.gte."${since}"`)).order('created_at', { ascending: false }).order('id');
      });
    },
    insertTask: async row => must(await sb.from('team_tasks').insert(row)),
    updateTask: async (id, fields) => must(await sb.from('team_tasks').update(fields).eq('id', id)),
    // Marked rather than erased, so the change reaches the member live (an UPDATE); erased a day later.
    async deleteTask(id) {
      must(await sb.from('team_tasks').update({ deleted_at: new Date().toISOString() }).eq('id', id));
      const dayAgo = new Date(Date.now() - 86400000).toISOString();
      try { must(await sb.from('team_tasks').delete().lt('deleted_at', dayAgo)); } catch {}   // tidying only
    },
    setStatus: async (id, status) => must(await sb.rpc('set_task_status', { p_id: id, p_status: status })),
    leave: async (teamId, userId) => must(await sb.from('members').delete().eq('team_id', teamId).eq('user_id', userId)),
    /** Calls back on any change to the team's cards or members (the server only sends what this user may see). */
    // New and changed rows only. Supabase can neither filter nor RLS-check DELETE events, so listening
    // for them would bring every team's deletions on the project. Deleting a card marks it (an UPDATE),
    // and a removed member's cards are unassigned (also an UPDATE), so both still arrive live.
    subscribe(teamId, cb) {
      let ch = sb.channel(`flow-team-${teamId}`);
      for (const table of ['team_tasks', 'members']) for (const event of ['INSERT', 'UPDATE']) {
        ch = ch.on('postgres_changes', { event, schema: 'public', table, filter: `team_id=eq.${teamId}` }, () => cb());
      }
      ch.subscribe(status => { if (status === 'SUBSCRIBED') cb(); });
      return () => { sb.removeChannel(ch); };
    },
  };
}

module.exports = { supabaseBackend };
