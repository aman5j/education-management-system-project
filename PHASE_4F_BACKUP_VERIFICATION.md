# Phase 4F backup verification

## Current evidence

The saved Phase 4F notes refer to `C:\Users\hp\EMS-Backups\education_management_system-20261203-142813.archive.gz` (7,815,822 bytes). The archive itself is outside this workspace and its current presence, bytes, and contents were not re-established in this review. The saved script output does not show a successful archive listing or restore. `tar -tf` failed because a MongoDB `mongodump --archive --gzip` archive is a gzip-compressed MongoDB archive stream, not a tar archive. A tar failure does not establish corruption.

Install MongoDB Database Tools for Windows from MongoDB's official Database Tools distribution, including `mongodump.exe` and `mongorestore.exe`, then open a new PowerShell and verify `Get-Command mongorestore,mongodump`. Never put credentials in command-line arguments or logs. Set `PHASE4F_BACKUP_ARCHIVE` to the archive path and `PHASE4F_TENANT_DATABASE` to the exact shared tenant database name (currently reported as `education_management_system`). `PLATFORM_MONGO_URI` must select `ems_platform` after its local configuration is corrected.

```powershell
$env:PHASE4F_BACKUP_ARCHIVE = 'C:\Users\hp\EMS-Backups\education_management_system-20261203-142813.archive.gz'
mongorestore --archive="$env:PHASE4F_BACKUP_ARCHIVE" --gzip --dryRun --verbose
```

Inspect the archive namespace list using MongoDB Database Tools (not tar):

```powershell
mongorestore --archive="$env:PHASE4F_BACKUP_ARCHIVE" --gzip --dryRun --verbose 2>&1 | Select-String 'preparing collections|found collection|finished|error'
```

`--dryRun` validates the restore plan but does not prove a successful restore. Do not infer database coverage from the filename. Check that namespaces include collections under both `education_management_system.` and `ems_platform.`. If the archive only covers one database, make separate dumps for each; platform state must have an independently verified backup.

For coverage and a restore test, use an isolated MongoDB deployment or a disposable test cluster and **new, verified-nonexistent** database names. Never use `--drop`; never point the restore at production or an existing database. Example after setting `PHASE4F_RESTORE_TEST_URI` to a dedicated disposable cluster URI, and confirming both database names do not exist there:

```powershell
$env:PHASE4F_TENANT_DATABASE = 'ems_phase4f_restore_tenant_disposable'
$env:PHASE4F_PLATFORM_DATABASE = 'ems_phase4f_restore_platform_disposable'
mongorestore --uri="$env:PHASE4F_RESTORE_TEST_URI" --archive="$env:PHASE4F_BACKUP_ARCHIVE" --gzip --nsFrom='education_management_system.*' --nsTo="$env:PHASE4F_TENANT_DATABASE.*" --stopOnError --verbose
mongorestore --uri="$env:PHASE4F_RESTORE_TEST_URI" --archive="$env:PHASE4F_BACKUP_ARCHIVE" --gzip --nsFrom='ems_platform.*' --nsTo="$env:PHASE4F_PLATFORM_DATABASE.*" --stopOnError --verbose
```

These commands assume both source namespaces are in the archive. Verify each disposable database's collection list and representative counts against archive metadata after restore. If either source namespace is absent, record coverage as failed and obtain a separate backup. Do not delete the disposable databases as part of this task.

**Status: BLOCKED.** Database Tools availability, archive integrity, tenant coverage, platform coverage, and isolated restore have not been established by repository evidence.
