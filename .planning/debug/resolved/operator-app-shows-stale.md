---
status: resolved
trigger: "operator app shows stale readings after reconnect"
created: 2026-12-13
updated: 2026-12-13
---

# Debug: operator app shows stale readings after reconnect

## Symptoms

DATA_START
- expected: When the ESP32 reconnects, the operator app should restore the current (live) readings and clear the offline banner.
- actual: After the ESP32 comes back online, the operator app keeps showing old readings and the offline banner stays up.
- trigger: The ESP32 reconnects (device went offline via power or Wi-Fi, then came back). Not a phone network drop or app backgrounding.
- errors: No error text reported; the offline/disconnected banner stays on screen even though the device is back.
- timeline: Started recently (worked before). Recent operator app commits: 9265e4e, c273fdd, ca599c7, efb90ea. There are also uncommitted working-copy changes in mobile_apps/operator_app/src/components/*.js.
- reproduction: Run the operator app, take the ESP32 offline (power or Wi-Fi), bring it back, and watch the Dashboard readings and banner.
DATA_END

## Context pointers

- Codebase map: .planning/codebase/ARCHITECTURE.md, INTEGRATIONS.md, CONCERNS.md
- Floorplan: `node floorplan/query.mjs find "<words>"` / `show <file>`
- Data path (per README): ESP32 -> Supabase (telemetry tables) / MQTT -> operator app (mobile_apps/operator_app)

## Current Focus

- hypothesis: H2: After its one initial fetch, DashboardScreen gets new readings ONLY from a single Supabase Realtime postgres_changes channel, with no subscribe-status handling, no re-fetch on (re)subscribe and no polling fallback; and "live vs offline" is recomputed only when some state changes. When that realtime subscription is not delivering (silent disconnect / server-side subscription drop / rows missed while the channel rejoins - documented Supabase behaviours), the new rows the ESP32 posts after reconnecting never reach the screen, so the old reading and the "Node Offline" badge stay until a manual pull-to-refresh or app restart. The public app (10 s poll) and web dashboard (3 s poll + 1 s watchdog) both have fallbacks; the operator Dashboard is the only client without one.
- reasoning_checkpoint:
    hypothesis: "Dashboard stays stale because its only post-mount update path is one realtime channel with no recovery; if it is not delivering when the ESP32 resumes posting, nothing ever re-fetches."
    confirming_evidence:
      - "DashboardScreen: fetchLatestReading() runs only on mount and on pull-to-refresh; no setInterval for readings; .subscribe() has no status callback."
      - "Firmware resumes POSTs every 5 s after Wi-Fi recovery with server-side created_at; DB trigger path is sound -> rows exist after reconnect, so the gap is in delivery to the app."
      - "public_app/App.js polls every 10 s and web_dashboard/app.js polls every 3 s with a 1 s watchdog; operator Dashboard has neither."
      - "Supabase docs document silent realtime disconnections / subscriptions going quiet without client errors."
    falsification_test: "If, on the device, the realtime channel stays SUBSCRIBED and the INSERT callback fires for the post-reconnect rows yet the badge still shows offline, H2 is wrong (would point at render logic)."
    fix_rationale: "Add an independent recovery path: poll latest reading every 5 s, re-fetch whenever the channel reports SUBSCRIBED (catches rows missed during rejoin), recreate the channel on CHANNEL_ERROR/TIMED_OUT/CLOSED, and tick a clock so live/offline is re-evaluated. Ignore older rows so poll and realtime cannot regress each other."
    blind_spots: "Could not observe the realtime socket on the phone, and could not insert test rows (would write to the production DB and fire the alerts trigger); ESP32 is currently not posting (latest reading 2026-11-13)."
- note: channel recreation on error was dropped from the plan; realtime-js already rejoins on its own and the 5 s poll covers the gap.
- next_action: human-verify on a phone: run operator app, take ESP32 offline >30 s (badge -> Node Offline), bring it back, confirm Dashboard shows Live Sync with new readings within ~5-10 s of the first new row.

## Evidence

- timestamp: 2026-12-13
  checked: firmware network_telemetry.cpp runNetworkLoop/maintainWiFi/sendSupabaseTelemetry
  found: After Wi-Fi recovery the 5 s loop resumes POSTing to sensor_telemetry; payload has no client timestamp. Firmware working-copy diff only touches the manual-mode timeout.
  implication: Firmware resumes uploads after reconnect; not the cause.
- timestamp: 2026-12-13
  checked: database/schema.sql readings + sensor_telemetry INSTEAD OF trigger, realtime publication
  found: created_at is server-set (NOW()); readings is in supabase_realtime publication; schema working-copy diff only changes FK ON DELETE rules.
  implication: New rows after reconnect have fresh created_at and are broadcast; DB is not the cause.
- timestamp: 2026-12-13
  checked: DashboardScreen.js data path (fetchLatestReading, realtime INSERT handler, isHardwareLive)
  found: Readings only update via one initial fetch on mount + realtime INSERTs on channel 'operator-dashboard-readings'. isHardwareLive = hasRealData && (Date.now()-updatedAt) <= 30 s, computed at render only; no polling fallback, no tick, no subscribe status handling. Working-copy diff of this file is UI-only (FadeInView/PulseDot), data logic unchanged.
  implication: If the realtime channel is not live, the screen never recovers until manual pull-to-refresh / app restart.
- timestamp: 2026-12-13
  checked: node_modules/@supabase/realtime-js 2.117.3 RealtimeClient.channel/removeChannel, RealtimeChannel.subscribe/on
  found: channel(topic) returns an existing channel with the same topic; removeChannel awaits unsubscribe (leave ack) before teardown; subscribe() only joins if the channel is closed; onClose -> socket._remove(this).
  implication: Remount with the same topic while the old channel is leaving yields a channel that never re-joins and is then removed (H1 mechanism).

- timestamp: 2026-12-13
  checked: Scratchpad Node repro (operator_app node_modules, project realtime server, read-only) of mount -> cleanup -> immediate remount on topic 'operator-dashboard-readings'
  found: mount1 SUBSCRIBED; cleanup fires CLOSED synchronously and removes it; mount2 creates a fresh channel and reaches SUBSCRIBED / joined.
  implication: Tab-switch remount does NOT leave a dead channel in realtime-js 2.117.3. H1 eliminated.
- timestamp: 2026-12-13
  checked: Read-only query of latest readings
  found: Latest row 2026-11-13; ESP32 not currently posting, so live INSERT delivery cannot be observed without writing to the production table (not done).
  implication: Device-side confirmation must be a human-verify step.
- timestamp: 2026-12-13
  checked: brand/motion.js FadeInView (new in working copy)
  found: Passes children straight through; no memoisation.
  implication: New animation wrappers do not freeze the readings.
- timestamp: 2026-12-13
  checked: Other clients' liveness logic
  found: public_app/App.js: realtime + setInterval(fetchLiveDamStatus, 10000). web_dashboard/app.js: realtime + 3 s polling + 1 s watchdog. Operator DashboardScreen: realtime only. commandService.js already adds a 2.5 s poll "in case realtime websocket is delayed".
  implication: Operator dashboard is the only client with no recovery path when realtime goes quiet.
- timestamp: 2026-12-13
  checked: Supabase troubleshooting docs (realtime silent disconnections / heartbeat / postgres changes)
  found: Subscriptions can stop receiving events without client-side errors; recommended mitigations are reconnect handling and re-fetching state.
  implication: Supports H2 as the mechanism class.

## Eliminated

- hypothesis: H1 - remount (tab switch) reuses a "leaving" channel with the same topic, leaving the Dashboard with a dead subscription
  evidence: Node repro on realtime-js 2.117.3 showed the old channel closes synchronously and the remount reaches SUBSCRIBED/joined.
  timestamp: 2026-12-13
- hypothesis: Firmware does not resume uploads after Wi-Fi/power recovery, or sends stale client timestamps
  evidence: runNetworkLoop keeps posting every 5 s once WL_CONNECTED; payload has no timestamp, created_at is server NOW().
  timestamp: 2026-12-13
- hypothesis: DB insert path fails after reconnect (sensor_telemetry trigger / alert-transition trigger)
  evidence: Both triggers are straightforward; working-copy schema diff only changes FK ON DELETE rules.
  timestamp: 2026-12-13
- hypothesis: New FadeInView wrapper freezes child content
  evidence: FadeInView renders {children} directly.
  timestamp: 2026-12-13

## Resolution

- root_cause: DashboardScreen (operator app) only updated readings from one initial fetch plus a single Supabase Realtime INSERT subscription. It had no subscribe-status handling, no re-fetch when the channel (re)joins, no polling fallback, and the live/offline check (Date.now() - updatedAt <= 30 s) was only re-evaluated when some unrelated state changed. When the realtime subscription is not delivering (documented silent disconnect / subscription drop / rows missed while rejoining), the rows the ESP32 posts after reconnecting never reach the screen, so it keeps the old reading and the Node Offline badge until pull-to-refresh or restart. The other clients (public app 10 s poll, web dashboard 3 s poll + 1 s watchdog) have a fallback; the operator dashboard did not.
- fix: mobile_apps/operator_app/src/components/DashboardScreen.js: (1) shared readingToTelemetry() mapper replaces the two duplicated mapping blocks; (2) applyReading() ignores rows not newer than the one on screen, so poll and realtime cannot regress each other or undo an optimistic command update with the same old row; (3) 5 s poll of the latest reading + clock tick (READINGS_POLL_MS) so readings recover and live/offline is re-evaluated even if realtime is quiet; (4) subscribe() status callback re-fetches on SUBSCRIBED (rejoin) and logs CHANNEL_ERROR/TIMED_OUT; (5) in-flight guard so overlapping fetches are skipped; poll interval cleared on unmount.
- verification: Static only. Babel parse of the edited file OK. Extracted helpers tested in Node: mapping matches the old logic (level, depth, labels, DHT 0/0 -> null); isNotNewer skips same/older rows and applies newer/first rows. Realtime remount behaviour checked with a read-only Node repro. NOT verified on a phone with a real ESP32 offline/online cycle (device not currently posting; no test rows written to the production table). UPDATE 2026-12-13: simulated bench test added, mobile_apps/operator_app/__tests__/DashboardReconnect.test.js (run: npm test in operator_app). It renders the real DashboardScreen with a fake Supabase and fake clock, keeps realtime silent, and plays ESP32 live -> offline -> back. Results: badge turns "Node Offline" by the first 5 s tick after the 30 s window; after the ESP32 posts again the poll restores "Live Sync" within 5 s with no refresh; a channel re-join (SUBSCRIBED) fetches the missed row at once; a late older row does not roll the screen back; unmount stops the poll and removes the channel. 4/4 pass on the fixed file; the same test fails 3/4 on the pre-fix file, so it detects the bug. Not yet seen on the physical ESP32 + phone.
- files_changed: [mobile_apps/operator_app/src/components/DashboardScreen.js]
