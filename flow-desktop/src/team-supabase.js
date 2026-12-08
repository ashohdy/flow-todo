'use strict';
// The team server: a Supabase project set up with supabase/schema.sql.
const { createClient } = require('@supabase/supabase-js');

const TASK_COLS = 'id,team_id,assignee,title,notes,due,time,prio,status,created_by,created_at,updated_at,done_at';
const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };

/**
 * @param {{url: string, key: string}} server
 * @param {{getItem: Function, setItem: Function, removeItem: Function}} storage where the login session is kept (encrypted)
 */
function supabaseBackend({ url, key }, storage) {
  const sb = createClient(url, key, {
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'flow-team' },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  let uid = null;
  return {
    /** Signs in, or makes the account the first time. Returns the user id. */
    async signIn(email, password) {
      const a = await sb.auth.signInWithPassword({ email, password });
      if (!a.error) return (uid = a.data.user.id);
      if (!/Invalid login credentials/i.test(a.error.message)) throw new Error(a.error.message);
      const b = await sb.auth.signUp({ email, password });
      if (b.error) throw new Error(/already registered/i.test(b.error.message) ? 'Invalid login credentials' : b.error.message);
      if (!b.data.session) throw new Error('Email not confirmed');
      return (uid = b.data.user.id);
    },
    async restore() {
      const { data } = await sb.auth.getSession();
      return (uid = data.session ? data.session.user.id : null);
    },
    async signOut() { await sb.auth.signOut({ scope: 'local' }); },
    createTeam: async (team, name) => must(await sb.rpc('create_team', { p_team: team, p_name: name })),
    joinTeam: async (code, name) => must(await sb.rpc('join_team', { p_code: code, p_name: name })),
    inviteCode: async teamId => must(await sb.rpc('invite_code', { p_team: teamId })),
    newInviteCode: async teamId => must(await sb.rpc('new_invite_code', { p_team: teamId })),
    members: async teamId => must(await sb.from('members').select('user_id,name,role').eq('team_id', teamId).order('joined_at')),
    myTasks: async teamId => must(await sb.from('team_tasks').select(TASK_COLS).eq('team_id', teamId).eq('assignee', uid).order('created_at', { ascending: false }).limit(500)),
    teamTasks: async teamId => must(await sb.from('team_tasks').select(TASK_COLS).eq('team_id', teamId).order('created_at', { ascending: false }).limit(1000)),
    insertTask: async row => must(await sb.from('team_tasks').insert(row)),
    updateTask: async (id, fields) => must(await sb.from('team_tasks').update(fields).eq('id', id)),
    deleteTask: async id => must(await sb.from('team_tasks').delete().eq('id', id)),
    setStatus: async (id, status) => must(await sb.rpc('set_task_status', { p_id: id, p_status: status })),
    leave: async (teamId, userId) => must(await sb.from('members').delete().eq('team_id', teamId).eq('user_id', userId)),
    /** Calls back on any change to the team's cards or members (the server only sends what this user may see). */
    subscribe(teamId, cb) {
      const ch = sb.channel(`flow-team-${teamId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'team_tasks', filter: `team_id=eq.${teamId}` }, () => cb())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `team_id=eq.${teamId}` }, () => cb())
        .subscribe(status => { if (status === 'SUBSCRIBED') cb(); });
      return () => { sb.removeChannel(ch); };
    },
  };
}

module.exports = { supabaseBackend };
