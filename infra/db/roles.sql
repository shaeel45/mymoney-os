-- Run once per database server, as the owner. Set passwords afterwards with \password <role>.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mymoney_app') THEN
    CREATE ROLE mymoney_app LOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mymoney_backup') THEN
    CREATE ROLE mymoney_backup LOGIN;
  END IF;
END $$;
