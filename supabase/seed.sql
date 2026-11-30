-- Seed for the LOCAL Supabase stack only (`supabase/config.toml` -> [db.seed]).
-- `npx supabase start` and `npx supabase db reset` run it after the migrations.
-- It never runs against a cloud project: deployments use scripts/deploy-migrations.sh,
-- which touches only supabase/migrations/.
--
-- What it gives you: ONE confirmed user you can sign in with right away, plus a
-- small deck so /library, /review and /dashboard have something to render.
--
--   email:    test@10xcards.local
--   password: test1234
--
-- Fixed ids keep the seed idempotent, so a re-run (or a hand `psql -f`) is a no-op
-- rather than a second deck. The password hash is computed here, so the plaintext
-- above is the only thing to remember.

-- ---------- the test user ----------
-- Confirmed on insert (email_confirmed_at), so sign-in works even if
-- [auth.email].enable_confirmations is turned back on.
insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_sso_user,
  is_anonymous,
  -- GoTrue reads these token columns into Go strings; a NULL there makes every
  -- sign-in fail with "Database error querying schema", so they must be ''.
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change
)
values (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-4000-8000-000000000001',
  'authenticated',
  'authenticated',
  'test@10xcards.local',
  extensions.crypt('test1234', extensions.gen_salt('bf')),
  now(),
  now(),
  now(),
  '{"provider": "email", "providers": ["email"]}'::jsonb,
  '{}'::jsonb,
  false,
  false,
  '',
  '',
  '',
  ''
)
on conflict (id) do nothing;

-- GoTrue needs the matching email identity, or signInWithPassword cannot find
-- the account by provider.
insert into auth.identities (
  id,
  user_id,
  provider_id,
  provider,
  identity_data,
  last_sign_in_at,
  created_at,
  updated_at
)
values (
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'email',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-000000000001',
    'email', 'test@10xcards.local',
    'email_verified', true,
    'phone_verified', false
  ),
  now(),
  now(),
  now()
)
on conflict (id) do nothing;

-- ---------- a small deck ----------
-- Two cards due now (so /review has a queue), one scheduled into the future, and
-- one draft (so /library's saved filter is visibly doing something). The SM-2
-- columns hold the values a real save/review writes: see src/lib/sm2.ts.
insert into public.cards (
  id, user_id, front, back, status, tag,
  next_due_at, interval_days, repetition, efactor, last_reviewed_at
)
values
  (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000001',
    'What does RLS stand for in Postgres?',
    'Row Level Security — per-row access policies enforced by the database.',
    'saved', 'postgres',
    now() - interval '1 day', 0, 0, 2.5, null
  ),
  (
    '00000000-0000-4000-8000-000000000102',
    '00000000-0000-4000-8000-000000000001',
    'What is the SM-2 E-Factor floor?',
    '1.3 — the easiness factor never drops below it.',
    'saved', 'srs',
    now() - interval '1 hour', 0, 0, 2.5, null
  ),
  (
    '00000000-0000-4000-8000-000000000103',
    '00000000-0000-4000-8000-000000000001',
    'Which Astro output mode does this app use?',
    'output: "server" — server-first rendering on Cloudflare Workers.',
    'saved', 'astro',
    now() + interval '6 days', 6, 2, 2.5, now()
  ),
  (
    '00000000-0000-4000-8000-000000000104',
    '00000000-0000-4000-8000-000000000001',
    'A draft the user has not accepted yet',
    'Drafts stay out of the review queue until they are saved.',
    'draft', null,
    null, 0, 0, 2.5, null
  )
on conflict (id) do nothing;
