-- Preserve the intended public read path while blocking all client-side writes.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.public_player_profiles
FROM anon, authenticated;

-- Explicitly assert the expected privilege state at migration time.
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.public_player_profiles', 'INSERT')
     OR has_table_privilege('anon', 'public.public_player_profiles', 'UPDATE')
     OR has_table_privilege('anon', 'public.public_player_profiles', 'DELETE')
     OR has_table_privilege('anon', 'public.public_player_profiles', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.public_player_profiles', 'INSERT')
     OR has_table_privilege('authenticated', 'public.public_player_profiles', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.public_player_profiles', 'DELETE')
     OR has_table_privilege('authenticated', 'public.public_player_profiles', 'TRUNCATE')
  THEN
    RAISE EXCEPTION 'Client write privileges remain on public.public_player_profiles';
  END IF;
END
$$;