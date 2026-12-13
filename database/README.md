# SDAS Supabase & PostgreSQL Database Architecture

## 1. Schema Design
- `schema.sql`: Contains the complete production PostgreSQL schema with extensions, tables, indexes, sanitized public view, and Row Level Security (RLS) policies.
- `seed_data.sql`: Calibrated telemetry records, alert logs, and encrypted contact records for local validation.

---

## 2. Access rules (`rls_hardening.sql`)

The anon key is inside the ESP32, both apps and the web page, so it is public. `rls_hardening.sql`
decides who may do what; without it, `schema.sql` lets the anon key write almost everything.

| Who | How they are recognised | May do |
|---|---|---|
| Public (apps, web page, no login) | anon key | Read readings, alerts, dams, app_config and the public views. Submit a flood report (always `PENDING`, unverified). Post chat messages as `CITIZEN`. Register a push token. |
| ESP32 node | anon key **plus** an `x-device-key` header whose SHA-256 is in `private.device_keys` (`public.is_device()`) | Insert readings (through `sensor_telemetry`), read commands, change only a command's `status`, get SMS recipients. |
| New account | signed in, `profiles.role = 'PENDING'` | Sign in and read its own profile. Nothing else. |
| Operator | `profiles.role = 'OPERATOR'` (`public.is_operator()`) | Send gate commands, manage contacts, alerts, SMS jobs, flood reports, operator chat messages, write the audit log. |
| Admin | `profiles.role = 'ADMIN'` (`public.is_admin()`) | Everything an operator can, plus `app_config` (update links), dam limits, reading the audit log and every profile. |

All compatibility views (`sensor_telemetry`, `dam_alerts`, `operator_commands`, `emergency_contacts`,
`public_status*`, `public_dam_status_view`) use `security_invoker`, so they follow the same rules as
their tables instead of their owner's.

### Rolling it out (order matters)
1. **Device key in the firmware.** Make sure `SDAS_DEVICE_KEY` is set in
   `firmware/SDAS_ESP32_Firmware/secrets.h` (section 4 below), then flash the firmware that sends the
   `x-device-key` header. The current database ignores the header, so this is safe to do first.
2. **Device key in the database.** Register the same key's hash in `private.device_keys` (section 4,
   step 3). If the Serial Monitor already shows `SMS recipients loaded from Supabase`, this is done.
3. **Check who has access.** In the SQL editor:
   `SELECT email, role, created_at FROM public.profiles ORDER BY created_at;`
   Anyone who signed up before this change kept `OPERATOR`. Demote accounts you don't recognise:
   `UPDATE public.profiles SET role = 'PENDING' WHERE email = '...';`
   Make sure at least one real person is `ADMIN`.
4. **Run `rls_hardening.sql`** in the SQL editor (and again after every `schema.sql` run).
5. **Check it worked:** new readings keep arriving every ~5 s, a gate command from the operator app
   is picked up and marked `EXECUTED`, and the public app still loads.
6. **Approve new operators** by changing their role from `PENDING`:
   `UPDATE public.profiles SET role = 'OPERATOR' WHERE email = 'new.operator@example.com';`

To undo in an emergency, run `schema.sql` again (it restores the old open policies) and then fix the
cause before re-running `rls_hardening.sql`.

---

## 3. Notes (Nov 2026 review)
- `sensor_telemetry`, `operator_commands`, `emergency_contacts`, `public_dam_status_view` are **views** over `readings`, `commands`, `contacts` and `public_status`, kept for older firmware/apps.
- Without `rls_hardening.sql`, the policies in `schema.sql` let the public anon key read, insert and update almost every table (section 2).
- Run order: `schema.sql` → `seed_data.sql` (optional) → `rls_hardening.sql` (re-run after every `schema.sql`).

---

## 4. SMS recipients for the ESP32 (device key)
The node downloads the opted-in phone numbers from `contacts` every 10 minutes through
`public.get_sms_recipients(p_key)` (section 21 of `schema.sql`). The function returns numbers only
when `p_key` matches a key hash stored in `private.device_keys`, so the public anon key alone
still cannot read phone numbers. Since Dec 2026 the same key is **required**: `rls_hardening.sql` only
accepts readings and command-status changes that carry it in the `x-device-key` header (section 2).

One-time setup:
1. Pick a long random text (at least 12 characters), e.g. `sdas-7f3K9x-2Lq8vRw`.
2. In `firmware/SDAS_ESP32_Firmware/secrets.h` add: `#define SDAS_DEVICE_KEY "sdas-7f3K9x-2Lq8vRw"`
3. In the Supabase SQL editor run (same text):
   ```sql
   INSERT INTO private.device_keys (device_id, key_hash)
   VALUES ('ESP32_PUTTALAM_01', encode(extensions.digest('sdas-7f3K9x-2Lq8vRw', 'sha256'), 'hex'))
   ON CONFLICT (device_id) DO UPDATE SET key_hash = EXCLUDED.key_hash;
   ```
4. Flash the firmware. Serial Monitor shows `[CONTACTS] N SMS recipients loaded from Supabase.`

Without the key, the node uses the 4 `CONTACT_OPERATOR_*` numbers in `config.h`, and once
`rls_hardening.sql` is applied it can no longer upload readings or pick up commands. At most 10 numbers
are used (tier 1 first).

---

## 5. Push notifications when the public app is closed (optional)
`schema.sql` adds a row to `alerts` every time the stage changes. The public app shows a phone
notification for each new alert while it is open or in the background. To reach phones where
the app is fully closed, deploy the Edge Function in `supabase/functions/send-stage-push/`:

1. Supabase dashboard → **Edge Functions** → Deploy a new function → name `send-stage-push` →
   paste `supabase/functions/send-stage-push/index.ts` → Deploy.
2. **Database → Webhooks** → Create a new hook: table `public.alerts`, event **Insert**,
   type **Supabase Edge Functions**, function `send-stage-push`.
3. Test: insert an alert row with `stage = 'PRE_WARNING'`; phones with the public app installed
   (and notifications allowed) receive a push.

## 6. Dam
The project dam is **Tabbowa Dam (Puttalam)**, id `TABBOWA-01`. `KANTALAI-01` is kept only so
older rows stay valid. `seed_data.sql` is demo data only; do not run it on the database used for
the real bench test or the demo.

---

## 7. Flood report photos (Storage)
Run `storage_flood_photos.sql` once. It creates the public bucket `flood-photos` (images only, max 5 MB).
The public app may only add files under `reports/`; it cannot list, change or delete them.
Operators (signed in) can delete a photo.

