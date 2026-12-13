-- Owner-only, read-only snapshot for deployment review. No feature payloads returned.
begin read only;
select tablename, rowsecurity
from pg_tables
where schemaname='public' and tablename in ('stash_templates','stash_corrections');

select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname='public' and tablename in ('stash_templates','stash_corrections');

select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name in ('stash_templates','stash_corrections')
order by 1,2,3;

select active, feature_version, count(*) as templates,
 count(*) filter (where nullif(trim(item_name),'') is null
 or feature_data is null or length(feature_data) <> 4280) as review_format
from public.stash_templates group by 1,2;

with groups as (
 select feature_data, count(*) as copies, count(distinct lower(trim(item_name))) as labels
 from public.stash_templates where active group by feature_data
)
select count(*) filter(where copies>1) as duplicate_groups,
 count(*) filter(where labels>1) as conflicting_groups from groups;

select count(*) as corrections, count(*) - count(distinct feature_hash) as repeated_or_null_hashes
from public.stash_corrections;
rollback;
