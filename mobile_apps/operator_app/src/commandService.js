// Sends commands to the dam node and follows them until the node answers.
//
// A command is a row in public.commands. The ESP32 reads the table every ~5 s and sets the status to
// EXECUTED or REJECTED. It skips a command once expires_at has passed.
import { supabase } from './supabaseClient';
import { COMMAND_SCHEMA_VERSION } from './updateService';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 5 minutes matches the web dashboard and leaves room for phone/ESP32 clock differences.
const COMMAND_TTL_MS = 5 * 60 * 1000;
const POLL_MS = 2500;

export const COMMAND_NAMES = {
  AUTO: 'Return to automatic',
  MANUAL: 'Manual mode',
  OPEN_20: 'Open gate to 20%',
  OPEN_50: 'Open gate to 50%',
  CLOSE: 'Close gate',
  ESTOP: 'Emergency stop',
  PREWARN_SMS: 'Send SMS',
  SENSOR_2: 'Turn on both sensors',
  RGB: 'Invert warning light'
};

/**
 * Inserts a command into public.commands.
 * Returns { ok, id, status, expiresAt, message }
 */
export async function sendGateCommand(type, operatorUser, targetPercent = 0, extraParams = {}) {
  const pct = Math.min(Math.max(Number(targetPercent) || 0, 0), 50); // 50% safety hard limit
  const userId = operatorUser?.id;
  const expiresAt = new Date(Date.now() + COMMAND_TTL_MS).toISOString();

  const { data, error } = await supabase
    .from('commands')
    .insert([
      {
        schema_version: COMMAND_SCHEMA_VERSION,
        type,
        params: {
          target_percent: pct,
          operator: operatorUser?.email || null,
          issued_via: 'SDAS Operator App',
          timestamp: new Date().toISOString(),
          ...extraParams
        },
        // issued_by must be a real auth.users id (foreign key), otherwise the insert fails
        issued_by: userId && UUID_RE.test(userId) ? userId : null,
        status: 'PENDING',
        expires_at: expiresAt
      }
    ])
    .select('id, status');

  if (error) return { ok: false, id: null, status: null, expiresAt: null, message: error.message };
  const row = data && data[0];
  return { ok: true, id: row?.id || null, status: row?.status || 'PENDING', expiresAt, message: null };
}

// The status to show. A PENDING row past its expiry is never run by the node.
export function commandState(row, now = Date.now()) {
  if (row.status === 'PENDING' && row.expires_at && new Date(row.expires_at).getTime() < now) return 'EXPIRED';
  return row.status;
}

const DONE_MESSAGES = {
  EXECUTED: 'The dam node confirmed this command.',
  REJECTED: 'The dam node rejected this command. Nothing was changed.',
  EXPIRED: 'Expired before the node received it. It will not run.'
};

/**
 * Follows one command until it is EXECUTED, REJECTED or EXPIRED, or until `timeoutMs` passes.
 * TIMEOUT does not cancel it: the node still runs the command if it reconnects before expiry, and
 * the message says so.
 *
 * Calls onStatusChange({ status, message, done }). Returns a function that stops watching.
 */
export function watchCommandStatus(commandId, onStatusChange, { timeoutMs = 30000, expiresAt = null } = {}) {
  if (!commandId) {
    onStatusChange({ status: 'TIMEOUT', message: 'The command was saved, but its result cannot be followed.', done: true });
    return () => {};
  }

  let stopped = false;
  let acknowledged = false;
  let channel = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    clearInterval(poll);
    if (channel) supabase.removeChannel(channel);
  };
  const handle = (status) => {
    if (stopped) return;
    if (DONE_MESSAGES[status]) {
      stop();
      onStatusChange({ status, message: DONE_MESSAGES[status], done: true });
    } else if (status === 'ACKNOWLEDGED' && !acknowledged) {
      acknowledged = true;
      onStatusChange({ status, message: 'The dam node received it and is working on it.', done: false });
    }
  };

  const timer = setTimeout(() => {
    stop();
    const until = expiresAt
      ? ` before ${new Date(expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : ' in the next few minutes';
    onStatusChange({
      status: 'TIMEOUT',
      message: `Not confirmed yet. The node may be offline. The command will still run if the node reconnects${until}.`,
      done: true
    });
  }, timeoutMs);

  // Polling covers the case where the realtime connection is down.
  const poll = setInterval(async () => {
    try {
      const { data, error } = await supabase.from('commands').select('status, expires_at').eq('id', commandId).limit(1);
      if (!error && data && data.length > 0) handle(commandState(data[0]));
    } catch (e) {
      // network hiccup: the next poll tries again
    }
  }, POLL_MS);

  onStatusChange({ status: 'PENDING', message: 'Sent. Waiting for the dam node (about 5 seconds).', done: false });

  channel = supabase
    .channel(`cmd-watch-${commandId}-${Date.now()}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'commands', filter: `id=eq.${commandId}` },
      (payload) => handle(payload?.new?.status)
    )
    .subscribe();

  return stop;
}

/** Records an operator action. Returns an error message, or null when saved. */
export async function logAudit(action, operatorUser, payload = {}) {
  try {
    const { error } = await supabase.from('audit_log').insert([
      { action, payload: { ...payload, operator: operatorUser?.email || null, via: 'operator app' } }
    ]);
    return error ? error.message : null;
  } catch (e) {
    return e.message;
  }
}
