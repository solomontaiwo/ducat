// Writes made on this device notify the open subscriptions right away;
// changes from other devices arrive through Supabase Realtime.
const listeners = new Map();

export const onLocalChange = (topic, listener) => {
  if (!listeners.has(topic)) listeners.set(topic, new Set());
  listeners.get(topic).add(listener);
  return () => listeners.get(topic)?.delete(listener);
};

export const emitLocalChange = (topic) => {
  for (const listener of [...(listeners.get(topic) || [])]) {
    try {
      listener();
    } catch (error) {
      console.error("Change listener failed", error);
    }
  }
};

let channelSequence = 0;

// One private channel per user carries the change notices of every table the
// user owns (see the `broadcast_owner_change` trigger). Only the owner may
// join `user:<uid>`, and the messages name the table, never a row.
const userTopics = new Map();
// A screen that remounts (or React's development double effects) leaves and
// rejoins at once: the channel is kept a moment instead of being rejoined
// while the previous subscription is still leaving.
const TOPIC_RELEASE_DELAY_MS = 1000;

const notifyAll = (entry) => {
  for (const listeners of entry.listeners.values()) listeners.forEach((listener) => listener());
};

const joinUserTopic = (supabase, userId, table, listener) => {
  let entry = userTopics.get(userId);
  if (!entry) {
    entry = { listeners: new Map(), channel: null, release: null };
    const current = entry;
    current.channel = supabase
      .channel(`user:${userId}`, { config: { private: true } })
      .on("broadcast", { event: "change" }, (message) => {
        const changed = message?.payload?.table;
        const listeners = changed && current.listeners.get(changed);
        // An unknown table still means "something changed": reload everything.
        if (listeners) listeners.forEach((notify) => notify());
        else if (!changed) notifyAll(current);
      });
    // A (re)connection may have missed notices: every table reloads.
    current.channel.subscribe((status) => { if (status === "SUBSCRIBED") notifyAll(current); });
    userTopics.set(userId, entry);
  }
  clearTimeout(entry.release);
  entry.release = null;
  if (!entry.listeners.has(table)) entry.listeners.set(table, new Set());
  entry.listeners.get(table).add(listener);
  return () => {
    const listeners = entry.listeners.get(table);
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) entry.listeners.delete(table);
    if (entry.listeners.size > 0 || entry.release) return;
    entry.release = setTimeout(() => {
      entry.release = null;
      if (entry.listeners.size > 0 || userTopics.get(userId) !== entry) return;
      userTopics.delete(userId);
      supabase.removeChannel(entry.channel);
    }, TOPIC_RELEASE_DELAY_MS);
  };
};

/**
 * Calls `reload` now, after every local write on `topic` and after every
 * change made elsewhere to `table` rows owned by `userId`. Bursts are coalesced.
 *
 * `privateTopic` tables are announced on the owner's private broadcast topic.
 * The others use Postgres Changes filtered on `user_id`, which never includes
 * DELETE events: those cannot be filtered by row level security.
 */
export const watchTable = ({ supabase, table, topic = table, userId, reload, delayMs = 60, privateTopic = false }) => {
  let active = true;
  let timer = null;
  const schedule = () => {
    if (!active) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (active) reload(); }, delayMs);
  };
  const stopLocal = onLocalChange(topic, schedule);
  let stopRemote = () => {};
  try {
    if (privateTopic) {
      stopRemote = joinUserTopic(supabase, userId, table, schedule);
    } else {
      channelSequence += 1;
      const channel = supabase
        .channel(`${table}:${userId}:${channelSequence}`)
        .on("postgres_changes", { event: "*", schema: "public", table, filter: `user_id=eq.${userId}` }, schedule);
      channel.subscribe((status) => { if (status === "SUBSCRIBED") schedule(); });
      stopRemote = () => supabase.removeChannel(channel);
    }
  } catch (error) {
    console.warn(`Realtime unavailable for ${table}`, error);
  }
  reload();
  const onVisible = () => { if (document.visibilityState === "visible") schedule(); };
  window.addEventListener("online", schedule);
  window.addEventListener("focus", schedule);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    active = false;
    clearTimeout(timer);
    stopLocal();
    window.removeEventListener("online", schedule);
    window.removeEventListener("focus", schedule);
    document.removeEventListener("visibilitychange", onVisible);
    stopRemote();
  };
};

/** Leaves every private user topic at once (used on sign-out and by tests). */
export const closeUserTopics = (supabase) => {
  for (const [userId, entry] of userTopics) {
    clearTimeout(entry.release);
    userTopics.delete(userId);
    supabase?.removeChannel(entry.channel);
  }
};
