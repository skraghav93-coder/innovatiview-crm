-- [020] Hardening before the code is public
-- Functions that are only used inside the database (by triggers) cannot be called from outside any more.
-- Nothing in the app changes. Safe to run again.
revoke execute on function public.link_profiles(text) from public, anon, authenticated;
