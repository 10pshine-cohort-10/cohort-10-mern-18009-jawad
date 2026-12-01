/*
  Recover Cloudinary public IDs when they can be derived safely.
  Users without a profile image remain valid and both metadata
  columns stay nullable, matching the Prisma schema.
*/

UPDATE "users"
SET "profile_image_public_id" = regexp_replace(
  regexp_replace(
    split_part("profile_image_url", '/upload/', 2),
    '^v[0-9]+/',
    ''
  ),
  E'\\.[A-Za-z0-9]+$',
  ''
)
WHERE "profile_image_public_id" IS NULL
  AND "profile_image_url" IS NOT NULL
  AND "profile_image_url"
    LIKE 'https://res.cloudinary.com/%/image/upload/%';