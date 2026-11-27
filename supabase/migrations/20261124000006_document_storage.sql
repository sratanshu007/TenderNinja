
-- Private document bucket
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'documents',
  'documents',
  false,
  5242880,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Create policies only if they do not already exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'docs_read'
  ) THEN
    CREATE POLICY docs_read ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'documents'
        AND public.can_access_business(
          ((storage.foldername(name))[1])::uuid
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'docs_insert'
  ) THEN
    CREATE POLICY docs_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'documents'
        AND public.can_access_business(
          ((storage.foldername(name))[1])::uuid
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'docs_update'
  ) THEN
    CREATE POLICY docs_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'documents'
        AND public.can_access_business(
          ((storage.foldername(name))[1])::uuid
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'docs_delete'
  ) THEN
    CREATE POLICY docs_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'documents'
        AND public.can_access_business(
          ((storage.foldername(name))[1])::uuid
        )
      );
  END IF;
END $$;
