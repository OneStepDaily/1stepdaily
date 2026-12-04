/* ============================================================
   ONE STEP DAILY — site settings
   These two values connect the website to Supabase (the free
   database that stores members, check-ins, recordings and photos).
   It is safe for them to be public: the "anon key" can only do
   what the rules in supabase-setup.sql allow.
   Right now this uses the same Supabase project as IN & OUT
   Pilates; all One Step Daily tables start with "osd_".
   ============================================================ */
window.OSD_CONFIG = {
  SUPABASE_URL: "https://xqwyvrdqcivlbdlvrhsx.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhxd3l2cmRxY2l2bGJkbHZyaHN4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMyNzEyNDQsImV4cCI6MjA5ODg0NzI0NH0.SzOyGtR4W5ULiFUWeS0Fvrv_5oiXnvrfpPaw3H6fd9U",
  BUCKET: "osd-media",
  KEEP_DAYS: 7,                 // photos and recordings show for 7 days
  STORAGE_LIMIT_BYTES: 1073741824, // Supabase free plan: 1 GB
  CHALLENGE_START: "2026-12-04" // Day 1
};
