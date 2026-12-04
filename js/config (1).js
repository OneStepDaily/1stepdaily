/* ============================================================
   ONE STEP DAILY — site settings
   These two values connect the website to Supabase (the free
   database that stores members, check-ins, recordings and photos).
   It is safe for them to be public: the "anon key" can only do
   what the rules in supabase-setup.sql allow.
   This is the One Step Daily Supabase project (its own account).
   ============================================================ */
window.OSD_CONFIG = {
  SUPABASE_URL: "https://rtgfoorgncogxzwchfuh.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_9xDi1AWrLUCToJPLcnzDuQ_FyXynxZK",
  BUCKET: "osd-media",
  KEEP_DAYS: 7,                 // photos and recordings show for 7 days
  STORAGE_LIMIT_BYTES: 1073741824, // Supabase free plan: 1 GB
  CHALLENGE_START: "2026-12-04" // Day 1
};
