#ifndef SDAS_SECRETS_H
#define SDAS_SECRETS_H

// ============================================================================
// SDAS FIRMWARE CREDENTIALS TEMPLATE
// Copy this file to "secrets.h" and enter your local network credentials.
// ============================================================================

#define WIFI_SSID                "YOUR_WIFI_NAME"
#define WIFI_PASSWORD            "YOUR_WIFI_PASSWORD"

// Optional backup Wi-Fi, used automatically when the main one is not available.
// Delete both lines if you only have one network.
#define WIFI_SSID_2              "YOUR_BACKUP_WIFI_NAME"
#define WIFI_PASSWORD_2          "YOUR_BACKUP_WIFI_PASSWORD"

// Supabase REST Endpoint (Insert-Only Device Anon Key - NEVER service_role)
#define SUPABASE_URL             "https://gpxakbveqnzqqpxvtkgf.supabase.co"
#define SUPABASE_ANON_KEY        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdweGFrYnZlcW56cXFweHZ0a2dmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4MzAwNjcsImV4cCI6MjEwNzQwNjA2N30.dv_53Z7HzHIl8e-5BhVBx1OYYbE2L5GhyZZkbzTvEgU"

// REQUIRED once database/rls_hardening.sql is applied: the database only accepts readings
// and command-status updates that carry this key (sent as the "x-device-key" header). It also
// lets the node download SMS recipients (contacts added in the apps).
// Choose any long random text (at least 12 characters), put it here, and register the SAME
// text in the database (database/schema.sql section 21 / database/README.md "Access rules").
#define SDAS_DEVICE_KEY          "change-me-to-a-long-random-text"

#endif // SDAS_SECRETS_H
