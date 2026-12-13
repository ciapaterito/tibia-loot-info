-- Optional staging migration. No grants, roles or publication policies are changed.
-- Confirm existing column types and uploader versions before applying.
begin;
alter table public.stash_corrections
  add constraint correction_v3_envelope check (
    item_name is not null and length(trim(item_name)) between 1 and 120
    and item_name !~ '[[:cntrl:]]'
    and feature_version is not null and feature_version = 1
    and feature_data is not null and length(feature_data) = 4280
    and feature_hash is not null
    and feature_hash = encode(sha256(convert_to(feature_data,'UTF8')), 'hex')
    and source is not null
    and source in ('github-pages-stash-full32','github-pages-stash-masked32')
    and case when feature_data ~ '^[A-Za-z0-9+/]+==$' then
      substring(decode(feature_data,'base64') from 1 for 3) = decode('544203','hex')
      and get_byte(decode(feature_data,'base64'),3) =
        case when source='github-pages-stash-full32' then 1 else 0 end
      and get_byte(decode(feature_data,'base64'),6)=32
      and get_byte(decode(feature_data,'base64'),7)=0
      and substring(decode(feature_data,'base64') from 3081) <> decode(repeat('00',128),'hex')
    else false end
  ) not valid;
commit;
