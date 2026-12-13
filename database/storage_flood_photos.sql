-- SDAS: Supabase Storage bucket for photos attached to citizen flood reports (public app).
-- Run once in the Supabase SQL Editor, after schema.sql.
--
-- * Public bucket: operators (and the public feed) can open a photo by its URL.
-- * The public app (anon key) may only ADD files, only under reports/, only images, max 5 MB.
--   It cannot list, change or delete photos.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('flood-photos', 'flood-photos', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public app can upload flood photos" ON storage.objects;
CREATE POLICY "Public app can upload flood photos"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'flood-photos' AND (storage.foldername(name))[1] = 'reports');

-- Operators may delete a photo (for example an abusive upload).
DROP POLICY IF EXISTS "Operators can delete flood photos" ON storage.objects;
CREATE POLICY "Operators can delete flood photos"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'flood-photos');
