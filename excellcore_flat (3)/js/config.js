/* [01] CONFIG - Supabase URL and publishable key */
/* =====================================================================
   Supabase connection settings.
   The publishable (anon) key is designed to be public: Row Level Security
   in Supabase decides what each signed-in role can read and write.
   Never put the service_role key in this file.
   ===================================================================== */
const SB_URL = 'https://qrjhxxhhdkuneeuvvals.supabase.co';
const SB_KEY = 'sb_publishable_CBpxbmH9U-xq8Q2iKpAwfA_qsAeDgzw';

/* [47] Google Sheets copy of a project (Projects → a project → Google Sheets copy). The OAuth client ID of a Google Cloud
   "Web application" client is public (like the key above): add https://innovatiview-crm.vercel.app under its
   "Authorized JavaScript origins". The copy is made in the signed-in person's own Google Drive (scope drive.file:
   the portal can open only the files it made). Empty = the button explains what is missing. */
const GOOGLE_CLIENT_ID = '917691261444-bl2r4am9hlmenmm441j24rksaemu8qg7.apps.googleusercontent.com';
