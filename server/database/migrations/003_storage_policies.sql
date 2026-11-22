-- ==============================================================================
-- PrintNest Cloud SaaS — Supabase Storage Bucket & Security Policies Migration
-- Migration: 003_storage_policies.sql
-- Description: Private bucket configuration, file access controls, and
--              signed-url enforcement for 'printnest-print-files'.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. CREATE PRIVATE STORAGE BUCKET
-- ------------------------------------------------------------------------------
-- Note: 'storage.buckets' is a built-in Supabase Storage catalog table.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'printnest-print-files',
    'printnest-print-files',
    false, -- STRICTLY PRIVATE: No public URL access permitted
    524288000, -- Maximum 500 MB per file
    ARRAY[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'image/jpeg',
        'image/png'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 524288000,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ------------------------------------------------------------------------------
-- 2. ENSURE RLS IS ENABLED ON STORAGE.OBJECTS
-- ------------------------------------------------------------------------------
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 3. POLICIES FOR STORAGE OBJECTS
-- ------------------------------------------------------------------------------

-- Service Role Policy: Backend API has full control over all files
DROP POLICY IF EXISTS "PrintNest Service Role Storage All" ON storage.objects;
CREATE POLICY "PrintNest Service Role Storage All" ON storage.objects
    FOR ALL
    TO service_role
    USING (bucket_id = 'printnest-print-files')
    WITH CHECK (bucket_id = 'printnest-print-files');

-- Disallow public anonymous downloads entirely.
-- Files can ONLY be downloaded via backend signed URLs (createSignedUrl)
-- or backend proxying with one-time file grants.
DROP POLICY IF EXISTS "Deny Public Anonymous Downloads" ON storage.objects;
CREATE POLICY "Deny Public Anonymous Downloads" ON storage.objects
    FOR SELECT
    TO anon
    USING (false);

-- Authenticated Shop Admin Policy:
-- Shop admins can read files belonging to their own shop's namespace:
-- e.g. path prefix matching 'shop_{shop_id}/...' or managed via backend service role.
DROP POLICY IF EXISTS "PrintNest Shop Admin Read Objects" ON storage.objects;
CREATE POLICY "PrintNest Shop Admin Read Objects" ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'printnest-print-files'
        AND (
            (storage.foldername(name))[1] = COALESCE(
                current_setting('request.jwt.claims', true)::jsonb->>'shop_id',
                ''
            )
            OR auth.role() = 'service_role'
        )
    );
